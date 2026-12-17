export interface DedupOptions<E> {
  /**
   * Takes the key if no one has: `true` the first time, `false` after. The
   * project supplies the store, e.g. a DynamoDB put with
   * `attribute_not_exists`, and how long it keeps a key.
   */
  readonly claim: (key: string) => Promise<boolean>;
  /** Gives the key back when handling fails, so the retry handles it. */
  readonly release?: (key: string) => Promise<void>;
  /** The key for an event. Default its `id`. */
  readonly key?: (event: E) => string;
}

export type DedupResult<R> =
  { readonly handled: true; readonly result: R } | { readonly handled: false };

export type Once<E> = <R>(event: E, handle: (event: E) => Promise<R>) => Promise<DedupResult<R>>;

/**
 * SNS and SQS deliver at least once, so a listener handles each event once by
 * claiming its key first. An event whose key is taken is skipped. If `handle`
 * throws, the key is released (when `release` is given) and the error
 * rethrown, so the message is retried and handled then; a failed release is
 * swallowed so the original error is the one thrown. Without `release` a
 * failed event is not handled again.
 */
export function createDedup<E extends { readonly id: string }>(options: DedupOptions<E>): Once<E> {
  const keyOf = options.key ?? ((event: E) => event.id);
  return async (event, handle) => {
    const key = keyOf(event);
    if (!(await options.claim(key))) return { handled: false };
    try {
      return { handled: true, result: await handle(event) };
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
  };
}
