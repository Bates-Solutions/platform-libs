import type { AnyPlatformEvent, EventType, PayloadMap, PlatformEvent } from './envelope.js';
import type { Publish, PublishInput } from './emitter.js';

export interface Recorder<D extends PayloadMap<D>> {
  /** Pass as the emitter's `publish`. */
  readonly publish: Publish;
  /** Every published event, in order. */
  readonly events: readonly AnyPlatformEvent<D>[];
  /** What each publish was given: topic, message and attributes. */
  readonly inputs: readonly PublishInput[];
  /** The published events of one type. */
  ofType<T extends EventType<D>>(type: T): PlatformEvent<D, T>[];
  /** Makes the next publish reject with `error`, to test the failure path. */
  failNext(error?: Error): void;
  clear(): void;
}

/**
 * An in-memory stand-in for SNS, for tests: pass `recorder.publish` to
 * `createEmitter` and assert on `recorder.events`.
 */
export function createRecorder<D extends PayloadMap<D>>(): Recorder<D> {
  const events: AnyPlatformEvent<D>[] = [];
  const inputs: PublishInput[] = [];
  let failure: Error | undefined;

  return {
    publish: (input) => {
      if (failure) {
        const error = failure;
        failure = undefined;
        return Promise.reject(error);
      }
      inputs.push(input);
      events.push(JSON.parse(input.message) as AnyPlatformEvent<D>);
      return Promise.resolve();
    },
    events,
    inputs,
    ofType: <T extends EventType<D>>(type: T) =>
      events.filter(
        (event): event is PlatformEvent<D, T> & AnyPlatformEvent<D> => event.type === type
      ),
    failNext(error = new Error('publish failed')) {
      failure = error;
    },
    clear() {
      events.length = 0;
      inputs.length = 0;
      failure = undefined;
    },
  };
}
