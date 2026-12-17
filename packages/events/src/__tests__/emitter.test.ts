import { mockClient } from 'aws-sdk-client-mock';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { createEmitter } from '../emitter.js';
import { EMIT_FAILED_METRIC } from '../metric.js';
import { createRecorder } from '../recorder.js';
import { CATALOG, TOPIC, silentLogger, type TestData } from './fixtures.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');

function setup(topicArn: string | undefined = TOPIC) {
  const recorder = createRecorder<TestData>();
  const logger = silentLogger();
  const lines: string[] = [];
  const { emit } = createEmitter<TestData>({
    catalog: CATALOG,
    topicArn: () => topicArn,
    source: () => 'admin-markets',
    publish: recorder.publish,
    logger,
    writeLine: (line) => lines.push(line),
    now: () => NOW,
    newId: () => 'uuid-1',
  });
  return { emit, recorder, logger, lines };
}

describe('createEmitter', () => {
  it('publishes the envelope with type and tenant as message attributes', async () => {
    const { emit, recorder } = setup();
    await emit(
      'mandis-mickles',
      'market.added',
      { kind: 'market', id: 'mkt_1' },
      { marketId: 'mkt_1' }
    );
    expect(recorder.inputs).toEqual([
      {
        topicArn: TOPIC,
        message: expect.any(String),
        attributes: { type: 'market.added', tenant: 'mandis-mickles' },
      },
    ]);
    expect(recorder.events).toEqual([
      {
        id: 'uuid-1',
        type: 'market.added',
        version: 1,
        tenant: 'mandis-mickles',
        occurredAt: '2026-12-16T12:00:00.000Z',
        source: 'admin-markets',
        subject: { kind: 'market', id: 'mkt_1' },
        data: { marketId: 'mkt_1' },
      },
    ]);
  });

  it('takes the catalog version, a deterministic id, the time of the fact and the actor', async () => {
    const { emit, recorder } = setup();
    await emit(
      'bisque-co',
      'product.updated',
      { kind: 'product', id: 'ITEM_1' },
      { itemId: 'ITEM_1', changes: ['name'] },
      {
        id: 'product.updated#ITEM_1#abc',
        occurredAt: '2026-12-15T08:00:00.000Z',
        actor: { kind: 'admin', sub: 'sub-1' },
      }
    );
    expect(recorder.ofType('product.updated')).toEqual([
      expect.objectContaining({
        id: 'product.updated#ITEM_1#abc',
        version: 2,
        occurredAt: '2026-12-15T08:00:00.000Z',
        actor: { kind: 'admin', sub: 'sub-1' },
      }),
    ]);
  });

  it('reads the source on every emit, not once', async () => {
    const recorder = createRecorder<TestData>();
    let source = 'admin-markets';
    const { emit } = createEmitter<TestData>({
      catalog: CATALOG,
      topicArn: () => TOPIC,
      source: () => source,
      publish: recorder.publish,
    });
    await emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
    source = 'admin-retailers';
    await emit('t', 'market.added', { kind: 'market', id: '2' }, { marketId: '2' });
    expect(recorder.events.map((event) => event.source)).toEqual([
      'admin-markets',
      'admin-retailers',
    ]);
  });

  it('does nothing without a topic ARN, and says so once', async () => {
    const { emit, recorder, logger, lines } = setup('');
    await emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
    await emit('t', 'market.added', { kind: 'market', id: '2' }, { marketId: '2' });
    expect(recorder.events).toEqual([]);
    expect(lines).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no topic ARN'), {
      source: 'admin-markets',
    });
  });

  it('never throws a failed publish into the caller; it writes one EMF line and logs', async () => {
    const { emit, recorder, logger, lines } = setup();
    recorder.failNext(new Error('AuthorizationError'));
    await expect(
      emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' })
    ).resolves.toBeUndefined();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      _aws: {
        Timestamp: NOW.getTime(),
        CloudWatchMetrics: [
          {
            Namespace: 'PlatformEvents',
            Dimensions: [['source']],
            Metrics: [{ Name: EMIT_FAILED_METRIC, Unit: 'Count' }],
          },
        ],
      },
      source: 'admin-markets',
      eventType: 'market.added',
      [EMIT_FAILED_METRIC]: 1,
    });
    expect(logger.error).toHaveBeenCalledWith('[events] publish failed', {
      source: 'admin-markets',
      type: 'market.added',
      tenant: 't',
      error: 'AuthorizationError',
    });
  });

  it('counts a failure against the namespace it is given', async () => {
    const recorder = createRecorder<TestData>();
    const lines: string[] = [];
    const { emit } = createEmitter<TestData>({
      catalog: CATALOG,
      topicArn: () => TOPIC,
      source: () => 'catalog-publisher',
      publish: recorder.publish,
      metricNamespace: 'GetMickled/PlatformEvents',
      logger: silentLogger(),
      writeLine: (line) => lines.push(line),
    });
    recorder.failNext();
    await emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
    expect(JSON.parse(lines[0] ?? '')._aws.CloudWatchMetrics[0].Namespace).toBe(
      'GetMickled/PlatformEvents'
    );
  });

  it('does not throw when the source itself fails, and counts it as unknown', async () => {
    const lines: string[] = [];
    const { emit } = createEmitter<TestData>({
      catalog: CATALOG,
      topicArn: () => TOPIC,
      source: () => {
        throw new Error('no function name');
      },
      publish: createRecorder<TestData>().publish,
      logger: silentLogger(),
      writeLine: (line) => lines.push(line),
    });
    await expect(
      emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' })
    ).resolves.toBeUndefined();
    expect(JSON.parse(lines[0] ?? '').source).toBe('unknown');
  });

  it('refuses an empty tenant or a type missing from the catalog, without throwing', async () => {
    const { emit, recorder, logger } = setup();
    await emit('', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
    // A caller that got past the types, e.g. from untyped code.
    await (emit as (...args: unknown[]) => Promise<void>)('t', 'nope', { kind: 'x', id: '1' }, {});
    expect(recorder.events).toEqual([]);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('does not throw when the logger itself fails', async () => {
    const recorder = createRecorder<TestData>();
    const { emit } = createEmitter<TestData>({
      catalog: CATALOG,
      topicArn: () => TOPIC,
      source: () => 's',
      publish: recorder.publish,
      writeLine: () => {
        throw new Error('stdout closed');
      },
    });
    recorder.failNext();
    await expect(
      emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' })
    ).resolves.toBeUndefined();
  });

  describe('without a publish option', () => {
    const sns = mockClient(SNSClient);
    afterEach(() => sns.reset());

    it('publishes through the client it is given', async () => {
      sns.on(PublishCommand).resolves({ MessageId: 'm-1' });
      const client = new SNSClient({ region: 'ca-central-1' });
      const { emit } = createEmitter<TestData>({
        catalog: CATALOG,
        topicArn: () => TOPIC,
        source: () => 'admin-markets',
        snsClient: client,
      });
      await emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
      expect(sns.commandCalls(PublishCommand)[0]?.thisValue).toBe(client);
    });

    it('publishes through SNS with String message attributes', async () => {
      sns.on(PublishCommand).resolves({ MessageId: 'm-1' });
      const { emit } = createEmitter<TestData>({
        catalog: CATALOG,
        topicArn: () => TOPIC,
        source: () => 'admin-markets',
        newId: () => 'uuid-1',
        now: () => NOW,
      });
      await emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' });
      const calls = sns.commandCalls(PublishCommand);
      expect(calls).toHaveLength(1);
      // Built by defaultSnsClient, not a bare SNSClient (whose default is 3).
      const client = calls[0]?.thisValue as SNSClient;
      await expect(client.config.maxAttempts()).resolves.toBe(2);
      const input = calls[0]?.args[0].input;
      expect(input?.TopicArn).toBe(TOPIC);
      expect(input?.MessageAttributes).toEqual({
        type: { DataType: 'String', StringValue: 'market.added' },
        tenant: { DataType: 'String', StringValue: 't' },
      });
      expect(JSON.parse(input?.Message ?? '')).toMatchObject({
        id: 'uuid-1',
        type: 'market.added',
      });
    });

    it('counts an SNS error as a failed publish', async () => {
      sns.on(PublishCommand).rejects(new Error('throttled'));
      const lines: string[] = [];
      const { emit } = createEmitter<TestData>({
        catalog: CATALOG,
        topicArn: () => TOPIC,
        source: () => 'admin-markets',
        logger: silentLogger(),
        writeLine: (line) => lines.push(line),
      });
      await expect(
        emit('t', 'market.added', { kind: 'market', id: '1' }, { marketId: '1' })
      ).resolves.toBeUndefined();
      expect(lines).toHaveLength(1);
    });
  });
});
