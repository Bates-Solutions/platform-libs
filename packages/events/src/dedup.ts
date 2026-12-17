import type { Logger } from './emitter.js';

export interface DedupOptions<E> {
  /**
   * The key for an event, named for the listener, e.g.
   * `social-drafter#${event.id}`: listeners sharing a claims table must not
   * take each other's keys.
   */
  readonly key: (event: E) => string;
  /**
   * Takes the key if no one holds it: `true` when taken, `false` when another
   * delivery holds it or has completed it. The project supplies the store,
   * e.g. a DynamoDB put with a condition.
   *
   * With `complete`, a claim not yet completed must expire after the
   * function's timeout (so a duplicate delivered while the handler runs finds
   * it held) and before the queue's visibility timeout (so the redelivery of
   * a handler that crashed or timed out, which releases nothing, can claim it
   * again). Without `complete`, the claim itself marks the key done and must
   * not expire, and an event whose handler crashed is not handled again.
   */
  readonly claim: (key: string) => Promise<boolean>;
  /** Marks the key done once `handle` succeeds, so it is never claimed again. */
  readonly complete?: (key: string) => Promise<void>;
  /** Gives the key back when `handle` throws, so the retry handles it. */
  readonly release?: (key: string) => Promise<void>;
  readonly logger?: Logger;
}

export type DedupResult<R> =
  { readonly handled: true; readonly result: R } | { readonly handled: false };

export type Once<E> = <R>(event: E, handle: (event: E) => Promise<R>) => Promise<DedupResult<R>>;

/**
 * SNS and SQS deliver at least once, so a listener handles each event once by
 * claiming its key first. An event whose key is taken is skipped.
 *
 * If `handle` throws, the key is released (when `release` is given) and the
 * error rethrown, so the message is retried and handled then; a failed
 * release is swallowed so the original error is the one thrown. If `handle`
 * succeeds, the key is completed (when `complete` is given); a failed
 * complete is logged, not thrown, since the work is done and a retry would
 * do it twice.
 */
export function createDedup<E>(options: DedupOptions<E>): Once<E> {
  const logger = options.logger ?? console;
  return async (event, handle) => {
    const key = options.key(event);
    if (!(await options.claim(key))) return { handled: false };
    let result;
    try {
      result = await handle(event);
    } catch (error) {
      if (options.release) {
        try {
          await options.release(key);
        } catch {
          // The handling error is the one that matters.
        }
      }
      throw error;
    }
    if (options.complete) {
      try {
        await options.complete(key);
      } catch (error) {
        logger.error('[events] could not mark a handled event done', {
          key,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { handled: true, result };
  };
}
