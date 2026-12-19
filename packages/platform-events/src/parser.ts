import type { AnyPlatformEvent, Catalog, PayloadMap } from './envelope.js';
import type { Logger } from './emitter.js';

/**
 * The part of an SQS Lambda event the parser reads. Structural, so the
 * package needs no `aws-lambda` types; Lambda's `SQSEvent` fits it.
 */
export interface SqsEventLike {
  readonly Records: readonly { readonly messageId: string; readonly body: string }[];
}

/** An event, with the SQS message it came in, for partial batch failure replies. */
export interface ParsedRecord<D> {
  readonly messageId: string;
  readonly event: AnyPlatformEvent<D>;
}

export interface ParserOptions<D extends PayloadMap<D>> {
  readonly catalog: Catalog<D>;
  readonly logger?: Logger;
}

export type Parse<D> = (event: SqsEventLike) => ParsedRecord<D>[];

/**
 * Reads a listener's SQS batch into typed events. Each record's body is the
 * envelope: the subscription uses raw message delivery, and a sender writing
 * to the queue directly sends the envelope too (an SNS notification wrapper
 * is unwrapped all the same). The type is read from the body, not from the
 * message attributes, which are only for filtering.
 *
 * A record that isn't an envelope, or whose type or version this catalog
 * doesn't know, is dropped with a log line: it would never parse, so a retry
 * can't help. A catalog holds one version per type, so emitter and listener
 * must agree on it. Bumping a type's version loses events in both directions
 * while the two deploy one at a time; where that matters, add a new type
 * instead of bumping the version.
 */
export function createParser<D extends PayloadMap<D>>(options: ParserOptions<D>): Parse<D> {
  const logger = options.logger ?? console;
  const catalog = options.catalog as Readonly<Record<string, { version: number } | undefined>>;

  return (sqsEvent) => {
    const parsed: ParsedRecord<D>[] = [];
    for (const record of sqsEvent.Records) {
      const event = envelopeOf(record.body);
      if (!event) {
        logger.warn('[events] dropped a message that is not an event', {
          messageId: record.messageId,
        });
        continue;
      }
      const entry = Object.hasOwn(catalog, event.type) ? catalog[event.type] : undefined;
      if (!entry || entry.version !== event.version) {
        logger.warn('[events] dropped an event this listener does not know', {
          messageId: record.messageId,
          id: event.id,
          type: event.type,
          version: event.version,
        });
        continue;
      }
      parsed.push({
        messageId: record.messageId,
        event: event as unknown as AnyPlatformEvent<D>,
      });
    }
    return parsed;
  };
}

interface LooseEvent {
  id: string;
  type: string;
  version: number;
}

function envelopeOf(body: string): LooseEvent | undefined {
  let value = parseJson(body);
  if (isRecord(value) && value.Type === 'Notification' && typeof value.Message === 'string') {
    value = parseJson(value.Message);
  }
  if (!isRecord(value)) return undefined;
  const { subject } = value;
  const ok =
    typeof value.id === 'string' &&
    typeof value.type === 'string' &&
    typeof value.version === 'number' &&
    typeof value.tenant === 'string' &&
    typeof value.occurredAt === 'string' &&
    typeof value.source === 'string' &&
    isRecord(subject) &&
    typeof subject.kind === 'string' &&
    typeof subject.id === 'string' &&
    isRecord(value.data);
  return ok ? (value as unknown as LooseEvent) : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
