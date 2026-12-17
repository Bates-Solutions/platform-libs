import { createDedup } from '../dedup.js';

function store() {
  const keys = new Set<string>();
  return {
    keys,
    claim: vi.fn(async (key: string) => {
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    }),
    release: vi.fn(async (key: string) => {
      keys.delete(key);
    }),
  };
}

describe('createDedup', () => {
  it('handles an event the first time and skips it after', async () => {
    const s = store();
    const once = createDedup({ claim: s.claim, release: s.release });
    const handle = vi.fn(async () => 'drafted');
    await expect(once({ id: 'evt-1' }, handle)).resolves.toEqual({
      handled: true,
      result: 'drafted',
    });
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

  it('releases the key and rethrows when handling fails, so the retry handles it', async () => {
    const s = store();
    const once = createDedup({ claim: s.claim, release: s.release });
    await expect(
      once({ id: 'evt-1' }, () => Promise.reject(new Error('Instagram down')))
    ).rejects.toThrow('Instagram down');
    expect(s.release).toHaveBeenCalledWith('evt-1');
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({
      handled: true,
      result: 'ok',
    });
  });

  it('rethrows the handling error, not a failed release', async () => {
    const once = createDedup({
      claim: async () => true,
      release: () => Promise.reject(new Error('throttled')),
    });
    await expect(once({ id: 'evt-1' }, () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom'
    );
  });

  it('keeps the key when there is no release', async () => {
    const s = store();
    const once = createDedup({ claim: s.claim });
    await expect(once({ id: 'evt-1' }, () => Promise.reject(new Error('boom')))).rejects.toThrow();
    await expect(once({ id: 'evt-1' }, async () => 'ok')).resolves.toEqual({ handled: false });
  });
});
