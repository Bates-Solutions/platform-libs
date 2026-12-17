import { createDedup } from '../dedup.js';
import { silentLogger } from './fixtures.js';

const byId = (event: { id: string }) => `drafter#${event.id}`;

function store() {
  const keys = new Map<string, 'claimed' | 'done'>();
  return {
    keys,
    claim: vi.fn(async (key: string) => {
      if (keys.has(key)) return false;
      keys.set(key, 'claimed');
      return true;
    }),
    complete: vi.fn(async (key: string) => {
      keys.set(key, 'done');
    }),
    release: vi.fn(async (key: string) => {
      keys.delete(key);
    }),
    /** A claim not completed in time lapses, as a store's expiry would. */
    expire: (key: string) => {
      if (keys.get(key) === 'claimed') keys.delete(key);
    },
  };
}

describe('createDedup', () => {
  it('handles an event the first time, completes its key and skips it after', async () => {
    const s = store();
    const once = createDedup({ key: byId, claim: s.claim, complete: s.complete });
    const handle = vi.fn(async () => 'drafted');
    await expect(once({ id: 'evt-1' }, handle)).resolves.toEqual({
      handled: true,
      result: 'drafted',
    });
    expect(s.complete).toHaveBeenCalledWith('drafter#evt-1');
    s.expire('drafter#evt-1');
    await expect(once({ id: 'evt-1' }, handle)).resolves.toEqual({ handled: false });
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('keys on what the key function returns', async () => {
    const s = store();
    const once = createDedup<{ id: string; subject: string }>({
      claim: s.claim,
      key: (event) => `post#${event.subject}`,
    });
    const handle = vi.fn(async () => undefined);
    await once({ id: 'a', subject: 'mkt_1' }, handle);
    await once({ id: 'b', subject: 'mkt_1' }, handle);
    expect(handle).toHaveBeenCalledTimes(1);
    expect(s.claim).toHaveBeenCalledWith('post#mkt_1');
  });

  it('lets two listeners on one claims table each handle the event', async () => {
    const s = store();
    const drafter = createDedup({ key: (e: { id: string }) => `drafter#${e.id}`, claim: s.claim });
    const mailer = createDedup({ key: (e: { id: string }) => `mailer#${e.id}`, claim: s.claim });
    await expect(drafter({ id: 'evt-1' }, async () => 1)).resolves.toMatchObject({ handled: true });
    await expect(mailer({ id: 'evt-1' }, async () => 2)).resolves.toMatchObject({ handled: true });
  });

  it('releases the key and rethrows when handling fails, so the retry handles it', async () => {
    const s = store();
    const once = createDedup({
      key: byId,
      claim: s.claim,
      complete: s.complete,
      release: s.release,
    });
    await expect(
      once({ id: 'evt-1' }, () => Promise.reject(new Error('Instagram down')))
    ).rejects.toThrow('Instagram down');
    expect(s.release).toHaveBeenCalledWith('drafter#evt-1');
    expect(s.complete).not.toHaveBeenCalled();
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({
      handled: true,
      result: 'ok',
    });
  });

  it('handles the redelivery of an event whose handler died once its claim lapses', async () => {
    const s = store();
    const once = createDedup({ key: byId, claim: s.claim, complete: s.complete });
    // The handler never returns (the function timed out): nothing is released.
    void once({ id: 'evt-1' }, () => new Promise(() => undefined));
    await vi.waitFor(() => expect(s.claim).toHaveBeenCalledTimes(1));
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({ handled: false });
    s.expire('drafter#evt-1');
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({
      handled: true,
      result: 'ok',
    });
  });

  it('rethrows the handling error, not a failed release', async () => {
    const once = createDedup({
      key: byId,
      claim: async () => true,
      release: () => Promise.reject(new Error('throttled')),
    });
    await expect(once({ id: 'evt-1' }, () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom'
    );
  });

  it('logs a failed complete and still reports the event handled', async () => {
    const logger = silentLogger();
    const once = createDedup({
      key: byId,
      claim: async () => true,
      complete: () => Promise.reject(new Error('throttled')),
      logger,
    });
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({
      handled: true,
      result: 'ok',
    });
    expect(logger.error).toHaveBeenCalledWith('[events] could not mark a handled event done', {
      key: 'drafter#evt-1',
      error: 'throttled',
    });
  });

  it('keeps the key when there is no release', async () => {
    const s = store();
    const once = createDedup({ key: byId, claim: s.claim });
    await expect(once({ id: 'evt-1' }, () => Promise.reject(new Error('boom')))).rejects.toThrow();
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({ handled: false });
  });
});
