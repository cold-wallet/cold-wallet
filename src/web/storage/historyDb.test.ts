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
afterEach(() => { vi.unstubAllGlobals(); });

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
