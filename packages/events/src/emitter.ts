import { randomUUID } from 'node:crypto';
import { PublishCommand, SNSClient, type SNSClientConfig } from '@aws-sdk/client-sns';
import type { Actor, Catalog, EventType, PayloadMap, PlatformEvent, Subject } from './envelope.js';
import { emitFailedMetricLine, stdoutLine, type WriteLine } from './metric.js';

/** What the emitter hands to SNS, or to a test recorder in its place. */
export interface PublishInput {
  readonly topicArn: string;
  /** The envelope, as JSON. */
  readonly message: string;
  /** SNS message attributes, for subscription filter policies. */
  readonly attributes: { readonly type: string; readonly tenant: string };
}

export type Publish = (input: PublishInput) => Promise<void>;

/** Where the emitter writes its log lines. `console` unless a test sets it. */
export interface Logger {
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
}

export interface EmitterOptions<D extends PayloadMap<D>> {
  readonly catalog: Catalog<D>;
  /** Read on every emit. Unset means the emitter does nothing (it logs once). */
  readonly topicArn: () => string | undefined;
  /** The emitting component, read on every emit (one bundle serves many functions). */
  readonly source: () => string;
  /** Replaces the SNS publish, e.g. with a recorder. */
  readonly publish?: Publish;
  /** The client the SNS publish uses. Default `defaultSnsClient()`, built on first use. */
  readonly snsClient?: SNSClient;
  /** The CloudWatch namespace of the failure metric. Default `PlatformEvents`. */
  readonly metricNamespace?: string;
  readonly logger?: Logger;
  readonly writeLine?: WriteLine;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

export interface EmitOptions {
  /** A deterministic id, when the same fact can be emitted twice. Default a uuid. */
  readonly id?: string;
  /** When the fact happened. Default now. */
  readonly occurredAt?: string;
  readonly actor?: Actor;
}

/** True when `T` is a union of more than one member. */
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;

/**
 * The payload `emit` takes for `type`. `type` must be one type, not a
 * union: with `'a' | 'b'`, `D[T]` would accept either payload for either
 * type, so a union gets `never`. A generic wrapper around `emit` types its
 * payload parameter with this, e.g.
 * `function emitFor<T extends EventType<D>>(type: T, data: EmitData<D, T>)`.
 */
export type EmitData<D, T extends EventType<D>> = true extends IsUnion<T> ? never : D[T];

export type Emit<D extends PayloadMap<D>> = <T extends EventType<D>>(
  tenant: string,
  type: T,
  subject: Subject,
  data: EmitData<D, T>,
  opts?: EmitOptions
) => Promise<void>;

export interface Emitter<D extends PayloadMap<D>> {
  readonly emit: Emit<D>;
}

/**
 * The project's `emit()`. It publishes after the caller's write succeeded and
 * never throws into the caller: a failed publish is logged with one EMF line
 * counting `PlatformEventEmitFailed` (dimension `source`) and the event is
 * lost. Delivery is best-effort; a listener that needs every event wants an
 * outbox, not this.
 */
export function createEmitter<D extends PayloadMap<D>>(options: EmitterOptions<D>): Emitter<D> {
  const logger = options.logger ?? console;
  const writeLine = options.writeLine ?? stdoutLine;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? randomUUID;
  const namespace = options.metricNamespace ?? 'PlatformEvents';
  let publish = options.publish;
  let warnedNoTopic = false;

  const emit: Emit<D> = async (tenant, type, subject, data, opts) => {
    let source = 'unknown';
    try {
      source = options.source();
      const topicArn = options.topicArn();
      if (!topicArn) {
        if (!warnedNoTopic) {
          warnedNoTopic = true;
          logger.warn('[events] no topic ARN set; events are not published', { source });
        }
        return;
      }
      const entry = options.catalog[type] as Catalog<D>[typeof type] | undefined;
      if (!entry) throw new Error(`unknown event type ${type}`);
      if (!tenant) throw new Error('tenant is empty');
      const event: PlatformEvent<D, typeof type> = {
        id: opts?.id ?? newId(),
        type,
        version: entry.version,
        tenant,
        occurredAt: opts?.occurredAt ?? now().toISOString(),
        source,
        ...(opts?.actor && { actor: opts.actor }),
        subject,
        data,
      };
      publish ??= snsPublish(options.snsClient ?? defaultSnsClient());
      await publish({
        topicArn,
        message: JSON.stringify(event),
        attributes: { type, tenant },
      });
    } catch (error) {
      try {
        writeLine(emitFailedMetricLine(namespace, source, type, now()));
        logger.error('[events] publish failed', {
          source,
          type,
          tenant,
          error: error instanceof Error ? error.message : String(error),
        });
      } catch {
        // Logging must not throw into the caller either.
      }
    }
  };

  return { emit };
}

/**
 * An `SNSClient` that gives up on a stalled publish: 1s to connect, 2s with
 * no response, two attempts. `emit()` is awaited after the caller's write,
 * and with the SDK's defaults (no request timeout, three attempts) a stalled
 * publish could hold the caller until the function times out. `config` is
 * merged over these, e.g. to set the region; `requestHandler` options are
 * merged over the handler defaults, and a handler instance is used as given.
 * A key set to `undefined` keeps the default.
 */
export function defaultSnsClient(config: SNSClientConfig = {}): SNSClient {
  const { requestHandler, ...rest } = config;
  return new SNSClient({
    maxAttempts: 2,
    ...withoutUndefined(rest),
    requestHandler: isHandler(requestHandler)
      ? requestHandler
      : // Without throwOnRequestTimeout, newer handlers only log a passed requestTimeout.
        { ...DEFAULT_HANDLER_OPTIONS, ...withoutUndefined(requestHandler ?? {}) },
  });
}

/** Drops keys set to `undefined`, so they keep the default instead of clearing it. */
function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

const DEFAULT_HANDLER_OPTIONS = {
  connectionTimeout: 1000,
  requestTimeout: 2000,
  throwOnRequestTimeout: true,
};

function isHandler(value: unknown): value is { handle: unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { handle?: unknown }).handle === 'function'
  );
}

/** The default publish, through one client built when the first event goes out. */
function snsPublish(client: SNSClient): Publish {
  return async ({ topicArn, message, attributes }) => {
    await client.send(
      new PublishCommand({
        TopicArn: topicArn,
        Message: message,
        MessageAttributes: {
          type: { DataType: 'String', StringValue: attributes.type },
          tenant: { DataType: 'String', StringValue: attributes.tenant },
        },
      })
    );
  };
}
