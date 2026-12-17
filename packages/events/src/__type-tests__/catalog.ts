// Compiled by `npm run typecheck`, never run. Each @ts-expect-error must
// still be an error, or tsc fails: this is the gate that a wrong payload or an
// unknown type does not compile.
import {
  createEmitter,
  createParser,
  type Catalog,
  type EmitData,
  type EventType,
  type PlatformEvent,
} from '../index.js';

// @ts-expect-error a payload that is a list, which the parser would drop
export type ListPayload = Catalog<{ 'tags.set': string[] }>;

// @ts-expect-error a payload that is a string
export type StringPayload = Catalog<{ 'note.added': string }>;

// @ts-expect-error a Date, which JSON turns into a string
export type DatePayload = Catalog<{ 'market.opened': Date }>;

// @ts-expect-error a Map, which JSON turns into {}
export type MapPayload = Catalog<{ 'stock.counted': Map<string, number> }>;

interface Data {
  'market.added': { marketId: string };
  'testimonial.approved': { testimonialId: string; source: 'tenant' | 'customer' };
}

const catalog: Catalog<Data> = {
  'market.added': { version: 1, description: 'A market became publicly listed' },
  'testimonial.approved': { version: 1, description: 'A testimonial was approved' },
};

// @ts-expect-error a catalog missing a type of its payload map
const _missing: Catalog<Data> = {
  'market.added': { version: 1, description: '' },
};

const { emit } = createEmitter<Data>({
  catalog,
  topicArn: () => undefined,
  source: () => 'type-test',
});

const subject = { kind: 'market', id: '1' };

void emit('t', 'market.added', subject, { marketId: '1' });
void emit('t', 'testimonial.approved', subject, { testimonialId: '1', source: 'customer' });

// @ts-expect-error a type not in the catalog
void emit('t', 'market.removed', subject, { marketId: '1' });

// @ts-expect-error a payload of the wrong shape
void emit('t', 'market.added', subject, { marketId: 1 });

// @ts-expect-error another type's payload
void emit('t', 'market.added', subject, { testimonialId: '1', source: 'tenant' });

// @ts-expect-error a field the payload doesn't have
void emit('t', 'market.added', subject, { marketId: '1', name: 'Saturday' });

// @ts-expect-error a value outside a literal union
void emit('t', 'testimonial.approved', subject, { testimonialId: '1', source: 'admin' });

// A generic wrapper types its payload with EmitData, and still checks callers.
function emitFor<T extends EventType<Data>>(type: T, data: EmitData<Data, T>) {
  return emit('t', type, subject, data);
}
void emitFor('market.added', { marketId: '1' });
// @ts-expect-error the wrapper still rejects another type's payload
void emitFor('market.added', { testimonialId: '1', source: 'tenant' });

declare const eitherType: 'market.added' | 'testimonial.approved';
// @ts-expect-error a type that could be either, with one type's payload
void emit('t', eitherType, subject, { marketId: '1' });

const parse = createParser<Data>({ catalog });
for (const { event } of parse({ Records: [] })) {
  switch (event.type) {
    case 'market.added': {
      const id: string = event.data.marketId;
      void id;
      // @ts-expect-error data is narrowed to this type's payload
      void event.data.testimonialId;
      break;
    }
    case 'testimonial.approved': {
      const ok: PlatformEvent<Data, 'testimonial.approved'> = event;
      void ok;
      break;
    }
  }
}
