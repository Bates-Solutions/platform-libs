import { randomUUID } from 'node:crypto';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { Actor, Catalog, EventType, PlatformEvent, Subject } from './envelope.js';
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

export interface EmitterOptions<D> {
  readonly catalog: Catalog<D>;
  /** Read on every emit. Unset means the emitter does nothing (it logs once). */
  readonly topicArn: () => string | undefined;
  /** The emitting component, read on every emit (one bundle serves many functions). */
  readonly source: () => string;
  /** Replaces the SNS publish, e.g. with a recorder. Without it an `SNSClient` is built on first use. */
  readonly publish?: Publish;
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

export type Emit<D> = <T extends EventType<D>>(
  tenant: string,
  type: T,
  subject: Subject,
  data: D[T],
  opts?: EmitOptions
) => Promise<void>;

export interface Emitter<D> {
  readonly emit: Emit<D>;
}

/**
 * The project's `emit()`. It publishes after the caller's write succeeded and
 * never throws into the caller: a failed publish is logged with one EMF line
 * counting `PlatformEventEmitFailed` (dimension `source`) and the event is
 * lost. Delivery is best-effort; a listener that needs every event wants an
 * outbox, not this.
 */
export function createEmitter<D>(options: EmitterOptions<D>): Emitter<D> {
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
      publish ??= snsPublish();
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

/** The default publish: one `SNSClient`, built when the first event goes out. */
function snsPublish(): Publish {
  const client = new SNSClient({});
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
