import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PublishCommand } from '@aws-sdk/client-sns';
import { defaultSnsClient } from '../emitter.js';

const credentials = { accessKeyId: 'test', secretAccessKey: 'test' };

// Against a local server that accepts each request and never answers, as a
// stalled SNS endpoint would.
describe('defaultSnsClient', () => {
  let server: Server;
  let requests = 0;
  let endpoint = '';

  beforeAll(async () => {
    server = createServer(() => {
      requests += 1;
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('gives up on a stalled publish after two attempts of 2s', async () => {
    const client = defaultSnsClient({
      endpoint,
      region: 'ca-central-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    const started = Date.now();
    await expect(
      client.send(new PublishCommand({ TopicArn: 'arn:aws:sns:ca-central-1:1:t', Message: '{}' }))
    ).rejects.toThrow();
    const elapsed = Date.now() - started;
    expect(requests).toBe(2);
    expect(elapsed).toBeGreaterThanOrEqual(3900);
    expect(elapsed).toBeLessThan(8000);
  }, 15_000);

  it('uses a handler instance as given', () => {
    const handler = {
      handle: () => Promise.reject(new Error('unused')),
      updateHttpClientConfig: () => undefined,
      httpHandlerConfigs: () => ({}),
    };
    const client = defaultSnsClient({
      region: 'ca-central-1',
      credentials,
      requestHandler: handler,
    });
    expect(client.config.requestHandler).toBe(handler);
  });

  it('keeps a default for a key set to undefined', async () => {
    requests = 0;
    const client = defaultSnsClient({
      endpoint,
      region: 'ca-central-1',
      credentials,
      maxAttempts: undefined,
      requestHandler: { requestTimeout: undefined },
    });
    await expect(client.config.maxAttempts()).resolves.toBe(2);
    await expect(
      client.send(new PublishCommand({ TopicArn: 'arn:aws:sns:ca-central-1:1:t', Message: '{}' }))
    ).rejects.toThrow('requestTimeout');
    expect(requests).toBe(2);
  }, 15_000);

  it('merges requestHandler options over its own, keeping the timeout an error', async () => {
    requests = 0;
    const client = defaultSnsClient({
      endpoint,
      region: 'ca-central-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      maxAttempts: 1,
      requestHandler: { requestTimeout: 300 },
    });
    const started = Date.now();
    await expect(
      client.send(new PublishCommand({ TopicArn: 'arn:aws:sns:ca-central-1:1:t', Message: '{}' }))
    ).rejects.toThrow('requestTimeout');
    expect(requests).toBe(1);
    expect(Date.now() - started).toBeLessThan(2000);
  }, 10_000);
});
