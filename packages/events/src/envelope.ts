/**
 * One entry in a project's event catalog: the type's current version and when
 * it fires. The catalog is the list of record, so `description` says exactly
 * when the event fires, not just what it is about.
 */
export interface CatalogEntry {
  readonly version: number;
  readonly description: string;
}

/**
 * The event types a project emits and listens for, keyed like its payload map.
 * `D` maps each type to the shape of its `data`, e.g.
 * `{ 'market.added': { marketId: string } }`.
 */
export type Catalog<D extends PayloadMap<D>> = { readonly [K in EventType<D>]: CatalogEntry };

/**
 * The constraint on a payload map: each type's `data` is a plain object, not
 * an array, a function, a primitive or a built-in JSON doesn't carry (a Date
 * becomes a string, a Map `{}`). The parser drops an event whose `data`
 * isn't an object, so a map that allowed one would compile and then lose or
 * mangle every event of that type.
 */
export type PayloadMap<D> = {
  [K in keyof D]: D[K] extends NotAPayload ? never : D[K] extends object ? D[K] : never;
};

type NotAPayload =
  | readonly unknown[]
  | ((...args: never[]) => unknown)
  | Date
  | RegExp
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | PromiseLike<unknown>;

/** The event type names of a payload map. */
export type EventType<D> = keyof D & string;

/** Who caused the event. `sub` is an identity provider subject, never an email. */
export interface Actor {
  readonly kind: 'admin' | 'system';
  readonly sub?: string;
}

/** What the event is about, e.g. `{ kind: 'market', id: 'mkt_123' }`. */
export interface Subject {
  readonly kind: string;
  readonly id: string;
}

/**
 * The envelope every event travels in. `data` is small and typed, ids first:
 * a listener reads current facts when it acts, so it never works from a stale
 * copy. No personal data goes in an event.
 */
export interface PlatformEvent<D, T extends EventType<D> = EventType<D>> {
  /** A uuid, or a deterministic id when the same fact can be emitted twice. */
  readonly id: string;
  readonly type: T;
  /** The catalog version of `type` this event was built against. */
  readonly version: number;
  /** The tenant the event belongs to, as the project names tenants. */
  readonly tenant: string;
  /** ISO time of the fact, not of the publish. */
  readonly occurredAt: string;
  /** The component that emitted it, e.g. `admin-retailers`. */
  readonly source: string;
  readonly actor?: Actor;
  readonly subject: Subject;
  readonly data: D[T];
}

/**
 * Any event of a catalog, as a union discriminated on `type`, so a listener
 * narrows `data` with a `switch (event.type)`.
 */
export type AnyPlatformEvent<D> = { [T in EventType<D>]: PlatformEvent<D, T> }[EventType<D>];
