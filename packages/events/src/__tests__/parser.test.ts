import { createParser } from '../parser.js';
import { CATALOG, silentLogger, type TestData } from './fixtures.js';

const EVENT = {
  id: 'evt-1',
  type: 'market.added',
  version: 1,
  tenant: 'mandis-mickles',
  occurredAt: '2026-12-16T12:00:00.000Z',
  source: 'admin-markets',
  subject: { kind: 'market', id: 'mkt_1' },
  data: { marketId: 'mkt_1' },
};

function setup() {
  const logger = silentLogger();
  return { parse: createParser<TestData>({ catalog: CATALOG, logger }), logger };
}

const record = (messageId: string, body: unknown) => ({
  messageId,
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

describe('createParser', () => {
  it('reads a raw-delivery body as a typed event, keeping the message id', () => {
    const { parse } = setup();
    const [first] = parse({ Records: [record('m-1', EVENT)] });
    expect(first).toEqual({ messageId: 'm-1', event: EVENT });
    // The union narrows on type.
    if (first?.event.type === 'market.added') {
      expect(first.event.data.marketId).toBe('mkt_1');
    }
  });

  it('unwraps an SNS notification body', () => {
    const { parse } = setup();
    const wrapped = { Type: 'Notification', MessageId: 'sns-1', Message: JSON.stringify(EVENT) };
    expect(parse({ Records: [record('m-1', wrapped)] })).toEqual([
      { messageId: 'm-1', event: EVENT },
    ]);
  });

  it('drops a type this catalog does not have', () => {
    const { parse, logger } = setup();
    expect(parse({ Records: [record('m-1', { ...EVENT, type: 'order.paid' })] })).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      '[events] dropped an event this listener does not know',
      { messageId: 'm-1', id: 'evt-1', type: 'order.paid', version: 1 }
    );
  });

  it('drops a version other than the catalog one', () => {
    const { parse } = setup();
    expect(parse({ Records: [record('m-1', { ...EVENT, version: 2 })] })).toEqual([]);
    const product = {
      ...EVENT,
      type: 'product.updated',
      version: 1,
      data: { itemId: 'I', changes: [] },
    };
    expect(parse({ Records: [record('m-2', product)] })).toEqual([]);
    expect(parse({ Records: [record('m-3', { ...product, version: 2 })] })).toHaveLength(1);
  });

  it('does not take an inherited property for a catalog entry', () => {
    const { parse } = setup();
    expect(parse({ Records: [record('m-1', { ...EVENT, type: 'toString' })] })).toEqual([]);
  });

  it.each([
    ['not JSON', '{nope'],
    ['an array', [EVENT]],
    ['no id', { ...EVENT, id: undefined }],
    ['a string version', { ...EVENT, version: '1' }],
    ['no tenant', { ...EVENT, tenant: undefined }],
    ['no subject id', { ...EVENT, subject: { kind: 'market' } }],
    ['no data', { ...EVENT, data: undefined }],
    ['a notification with a bad message', { Type: 'Notification', Message: 'nope' }],
  ])('drops a body that is %s', (_, body) => {
    const { parse, logger } = setup();
    expect(parse({ Records: [record('m-1', body)] })).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith('[events] dropped a message that is not an event', {
      messageId: 'm-1',
    });
  });

  it('keeps the good records of a mixed batch, in order', () => {
    const { parse } = setup();
    const out = parse({
      Records: [
        record('m-1', EVENT),
        record('m-2', 'junk'),
        record('m-3', { ...EVENT, id: 'evt-3' }),
      ],
    });
    expect(out.map((r) => r.messageId)).toEqual(['m-1', 'm-3']);
  });
});
