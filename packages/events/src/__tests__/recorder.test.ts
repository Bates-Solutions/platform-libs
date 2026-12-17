import { createRecorder } from '../recorder.js';
import type { TestData } from './fixtures.js';

const input = (type: string, id: string) => ({
  topicArn: 'arn',
  message: JSON.stringify({ id, type }),
  attributes: { type, tenant: 't' },
});

describe('createRecorder', () => {
  it('records each publish and filters by type', async () => {
    const recorder = createRecorder<TestData>();
    await recorder.publish(input('market.added', '1'));
    await recorder.publish(input('product.updated', '2'));
    expect(recorder.events.map((event) => event.id)).toEqual(['1', '2']);
    expect(recorder.inputs).toHaveLength(2);
    expect(recorder.ofType('product.updated').map((event) => event.id)).toEqual(['2']);
  });

  it('fails the next publish only, recording nothing for it', async () => {
    const recorder = createRecorder<TestData>();
    recorder.failNext(new Error('nope'));
    await expect(recorder.publish(input('market.added', '1'))).rejects.toThrow('nope');
    await recorder.publish(input('market.added', '2'));
    expect(recorder.events.map((event) => event.id)).toEqual(['2']);
  });

  it('clears what it recorded and a pending failure', async () => {
    const recorder = createRecorder<TestData>();
    await recorder.publish(input('market.added', '1'));
    recorder.failNext();
    recorder.clear();
    await recorder.publish(input('market.added', '2'));
    expect(recorder.events.map((event) => event.id)).toEqual(['2']);
  });
});
