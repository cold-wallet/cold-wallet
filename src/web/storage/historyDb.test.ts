import { browserHistoryDb } from './historyDb';

/** An IndexedDB with one connection after another: each runs a transaction, or fails it as told. */
function connections(...outcomes: ('ok' | 'gone' | 'lost' | 'aborted' | 'full')[]) {
  const opened: { closed: boolean }[] = [];
  const open = () => {
    const outcome = outcomes[opened.length];
    const state = { closed: false };
    opened.push(state);
    const db = {
      close: () => { state.closed = true; },
      transaction: () => {
        if (outcome === 'gone') throw new DOMException('The database connection is closing.', 'InvalidStateError');
        const request = { result: [] as unknown[], onsuccess: () => undefined as void };
        const store = { getAllKeys: () => ({ result: [] }), getAll: () => request };
        const error = outcome === 'lost' ? new DOMException('Connection to Indexed Database server lost', 'UnknownError')
          : outcome === 'full' ? new DOMException('full', 'QuotaExceededError') : null;
        const tx = { objectStore: () => store, error, oncomplete: () => undefined as void, onabort: () => undefined as void };
        queueMicrotask(() => {
          if (outcome !== 'ok') { tx.onabort(); return; }
          request.onsuccess();
          tx.oncomplete();
        });
        return tx;
      },
    };
    const req = { result: db, onsuccess: () => undefined as void };
    queueMicrotask(() => req.onsuccess());
    return req;
  };
  vi.stubGlobal('indexedDB', { open });
  return opened;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the connection to the history', () => {
  it.each(['gone', 'lost', 'aborted'] as const)('is opened again when it turns out to be %s', async (how) => {
    const opened = connections(how, 'ok');
    const db = browserHistoryDb();
    expect(await db.wallets()).toEqual([]);
    expect(opened.map((o) => o.closed)).toEqual([true, false]);
    await db.wallets();
    expect(opened).toHaveLength(2); // the new one stays
  });

  it('is tried once more at a time, and works again later', async () => {
    const opened = connections('gone', 'gone', 'ok');
    const db = browserHistoryDb();
    await expect(db.wallets()).rejects.toThrow('closing');
    expect(opened).toHaveLength(2);
    expect(await db.wallets()).toEqual([]);
  });

  it('stays when the disk is full', async () => {
    const opened = connections('full');
    const db = browserHistoryDb();
    await expect(db.wallets()).rejects.toThrow('full');
    await expect(db.wallets()).rejects.toThrow('full');
    expect(opened.map((o) => o.closed)).toEqual([false]);
  });
});

/** An IndexedDB that keeps what is put in it, as far as the history uses one. */
function keepingIndexedDb() {
  const stores: Record<string, Map<string, unknown>> = { records: new Map(), wallets: new Map() };
  const open = () => {
    const db = {
      close: () => undefined,
      transaction: () => {
        let pending = 0;
        const tx = { error: null, oncomplete: () => undefined as void, onabort: () => undefined as void, objectStore: (name: string) => {
          const kept = stores[name];
          const sorted = () => [...kept.entries()].sort(([a], [b]) => a < b ? -1 : 1);
          return {
            get: (key: unknown) => request(() => kept.get(JSON.stringify(key))),
            put: (value: unknown, key: unknown) => request(() => { kept.set(JSON.stringify(key), value); }),
            getAllKeys: () => request(() => sorted().map(([key]) => JSON.parse(key))),
            getAll: () => request(() => sorted().map(([, value]) => value)),
          };
        } };
        const request = (answer: () => unknown) => {
          const req = { result: undefined as unknown, onsuccess: null as (() => void) | null };
          pending++;
          queueMicrotask(() => {
            req.result = answer();
            req.onsuccess?.();
            if (--pending === 0) queueMicrotask(() => { if (pending === 0) tx.oncomplete(); });
          });
          return req;
        };
        return tx;
      },
    };
    const req = { result: db, onsuccess: () => undefined as void };
    queueMicrotask(() => req.onsuccess());
    return req;
  };
  vi.stubGlobal('indexedDB', { open });
}

describe('when a wallet was saved', () => {
  it("is the time given (a server's), or the device's but never back", async () => {
    keepingIndexedDb();
    const db = browserHistoryDb();
    const record = (rev: string) => ({ rev, thinnedAt: 0, data: new Uint8Array(1) });
    vi.spyOn(Date, 'now').mockReturnValue(5);
    expect(await db.replace('w', '2026-12', record('a'), undefined)).toBe(true);
    expect(await db.wallets()).toEqual([['w', 5]]);
    expect(await db.replace('w', '2026-12', record('b'), 'a', 1_000)).toBe(true);
    expect(await db.wallets()).toEqual([['w', 1_000]]);
    expect(await db.replace('w', '2026-12', record('c'), 'b')).toBe(true);
    expect(await db.wallets()).toEqual([['w', 1_000]]); // the device's clock is behind
    vi.spyOn(Date, 'now').mockReturnValue(2_000);
    expect(await db.replace('w', '2026-12', record('e'), 'c')).toBe(true);
    expect(await db.wallets()).toEqual([['w', 2_000]]); // and no longer
    expect(await db.replace('w', '2026-12', record('d'), 'a')).toBe(false); // another tab saved meanwhile
    expect(await db.wallets()).toEqual([['w', 2_000]]);
  });
});
