import { HistoryBalance, HistoryPoint } from '../../core/history/balanceHistory';
import { newCacheKey } from '../../core/utils/cacheKey';
import { memoryHistoryDb } from './historyDb';
import { createHistoryStore, WALLETS_KEPT } from './historyStore';

const MIN = 60_000, DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 3, 12);
const balances = new Map<string, HistoryBalance>([['a', { currency: 'BTC', name: 'Trezor', kind: 'crypto', source: 'manual' }]]);
const point = (at: number, amount = 1, complete = true): HistoryPoint =>
  ({ at, amounts: new Map([['a', amount]]), prices: new Map([['BTC', 60_000]]), sources: ['manual'], complete });
/** one at the device's time: no server answered */
const unsure = (at: number, amount = 1): HistoryPoint => ({ ...point(at, amount), unsure: true });
const times = async (store: ReturnType<typeof createHistoryStore>, key: string) => (await store.read(key)).points.map((p) => p.at);

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe('the history of a wallet', () => {
  it('is read back in order, months apart included', async () => {
    const store = createHistoryStore(memoryHistoryDb());
    const key = newCacheKey();
    const at = [NOW - 40 * DAY, NOW - 5 * DAY, NOW - MIN * 30, NOW];
    for (const t of at) await store.add(key, point(t), balances);
    const history = await store.read(key);
    expect(history.points.map((p) => p.at)).toEqual(at);
    expect(history.balances).toEqual(balances);
  });

  it('is empty for a key with none, and each key has its own', async () => {
    const store = createHistoryStore(memoryHistoryDb());
    const [mine, other] = [newCacheKey(), newCacheKey()];
    await store.add(mine, point(NOW), balances);
    expect((await store.read(other)).points).toEqual([]);
    await store.add(other, point(NOW, 7), balances);
    expect((await store.read(mine)).points[0].amounts.get('a')).toBe(1);
  });

  it('holds nothing readable: no names, currencies or keys', async () => {
    const db = memoryHistoryDb();
    const key = newCacheKey();
    await createHistoryStore(db).add(key, point(NOW), balances);
    const [[wallet]] = await db.wallets();
    const [[, record]] = await db.readAll(wallet);
    const stored = wallet + Buffer.from(record.data).toString('latin1');
    ['Trezor', 'BTC', key, Buffer.from(key, 'base64').toString('hex'), Buffer.from(key, 'base64').toString('latin1')]
      .forEach((secret) => expect(stored).not.toContain(secret));
  });

  it('is sealed to its month and its wallet', async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const key = newCacheKey();
    await store.add(key, point(NOW), balances);
    const [[wallet]] = await db.wallets();
    const record = (await db.read(wallet, '2026-12'))!;
    await db.replace(wallet, '2026-11', record, undefined);
    expect(await times(store, key)).toEqual([NOW]); // the copy can't be opened as another month
  });

  it('takes away the point asked for, and only it; one not there changes nothing', async () => {
    const store = createHistoryStore(memoryHistoryDb());
    const [key, other] = [newCacheKey(), newCacheKey()];
    const at = [NOW - 40 * DAY, NOW - 5 * DAY, NOW - 30 * MIN, NOW];
    for (const t of at) await store.add(key, point(t), balances);
    await store.add(other, point(NOW - 5 * DAY), balances);
    await store.remove(key, NOW - 5 * DAY);
    expect(await times(store, key)).toEqual([NOW - 40 * DAY, NOW - 30 * MIN, NOW]);
    expect(await times(store, other)).toEqual([NOW - 5 * DAY]);
    await store.remove(key, NOW - 6 * DAY);
    await store.remove(key, NOW - 400 * DAY);
    expect(await times(store, key)).toEqual([NOW - 40 * DAY, NOW - 30 * MIN, NOW]);
    // the last of its month too
    await store.remove(key, NOW - 40 * DAY);
    expect(await times(store, key)).toEqual([NOW - 30 * MIN, NOW]);
  });

  it('takes a point away while another tab saves one', async () => {
    const db = memoryHistoryDb();
    const [here, there] = [createHistoryStore(db), createHistoryStore(db)];
    const key = newCacheKey();
    await here.add(key, point(NOW - 60 * MIN), balances);
    await Promise.all([here.remove(key, NOW - 60 * MIN), there.add(key, point(NOW), balances)]);
    expect(await times(here, key)).toEqual([NOW]);
  });

  it('keeps the points of two tabs saving at once', async () => {
    const db = memoryHistoryDb();
    const tabs = [createHistoryStore(db), createHistoryStore(db), createHistoryStore(db)];
    const key = newCacheKey();
    await Promise.all(tabs.map((tab, i) => tab.add(key, point(NOW + i * 15 * MIN), balances)));
    expect(await times(tabs[0], key)).toEqual([NOW, NOW + 15 * MIN, NOW + 30 * MIN]);
  });

  it('keeps a complete point when the next one of those minutes has something missing', async () => {
    const store = createHistoryStore(memoryHistoryDb());
    const key = newCacheKey();
    await store.add(key, point(NOW), balances);
    await store.add(key, point(NOW + 5 * MIN, 2, false), balances);
    expect((await store.read(key)).points).toEqual([point(NOW)]);
    await store.add(key, point(NOW + 10 * MIN, 3), balances);
    expect((await store.read(key)).points).toEqual([point(NOW + 10 * MIN, 3)]);
  });

  it('says so when a point could not be kept', async () => {
    const db = memoryHistoryDb();
    const full = createHistoryStore({ ...db, replace: () => Promise.reject(new Error('QuotaExceededError')) });
    await expect(full.add(newCacheKey(), point(NOW), balances)).rejects.toThrow('Quota');
    const contested = createHistoryStore({ ...db, replace: async () => false });
    await expect(contested.add(newCacheKey(), point(NOW), balances)).rejects.toThrow('another tab');
  });

  it("thins nothing by the device's time: its clock may be ahead", async () => {
    const store = createHistoryStore(memoryHistoryDb());
    const key = newCacheKey();
    const at = Array.from({ length: 8 }, (_, i) => NOW + i * 15 * MIN);
    for (const t of at) await store.add(key, point(t), balances);
    await store.add(key, unsure(NOW + 400 * DAY), balances); // "a year on", by a clock that is ahead
    expect(await times(store, key)).toEqual([...at, NOW + 400 * DAY]);
    expect((await store.read(key)).points.map((p) => !!p.unsure)).toEqual([...at.map(() => false), true]);
  });

  it("thins away a point at the device's time that went into an older month, before the real one", async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const key = newCacheKey();
    const january = Date.UTC(2026, 0, 10, 12);
    await store.add(key, point(january), balances);
    await store.add(key, point(NOW - 2 * DAY), balances); // January thinned: one a day, and nothing due till 2028
    await store.add(key, unsure(january + 3 * 3_600_000, 2), balances); // a clock 11 months behind
    expect(await times(store, key)).toEqual([january, january + 3 * 3_600_000, NOW - 2 * DAY]);
    await createHistoryStore(db).add(key, point(NOW), balances); // the next look through the older months
    expect(await times(store, key)).toEqual([january, NOW - 2 * DAY, NOW]);
  });

  it('goes on after a damaged month, without touching the others', async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const key = newCacheKey();
    await store.add(key, point(NOW - 40 * DAY), balances);
    await store.add(key, point(NOW), balances);
    const [[wallet]] = await db.wallets();
    const record = (await db.read(wallet, '2026-12'))!;
    await db.replace(wallet, '2026-12', { ...record, rev: 'x', data: record.data.slice(0, 20) }, record.rev);
    expect(await times(store, key)).toEqual([NOW - 40 * DAY]);
    await store.add(key, point(NOW + 15 * MIN), balances);
    expect(await times(store, key)).toEqual([NOW - 40 * DAY, NOW + 15 * MIN]);
  });
});

describe('a key whose history is not on this device (a wallet restored from its backup)', () => {
  const days = [NOW, NOW + DAY, NOW + 2 * DAY, NOW + 40 * DAY];

  it('reads as no history, and a new one grows from there', async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const key = newCacheKey();
    expect(await store.read(key)).toEqual({ points: [], balances: new Map() });
    expect(await db.wallets()).toEqual([]); // looking leaves nothing behind
    for (const t of days) await store.add(key, point(t), balances);
    expect(await times(store, key)).toEqual(days);
    expect(await times(createHistoryStore(db), key)).toEqual(days); // the page opened again
  });

  it("leaves another wallet's history here as it was", async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const [other, restored] = [newCacheKey(), newCacheKey()];
    await store.add(other, point(NOW - DAY, 7), balances);
    for (const t of days) await store.add(restored, point(t), balances);
    expect(await times(store, restored)).toEqual(days);
    expect((await store.read(other)).points.map((p) => p.amounts.get('a'))).toEqual([7]);
  });

  it('grows too where what is kept under its name cannot be read at all', async () => {
    const db = memoryHistoryDb();
    const store = createHistoryStore(db);
    const key = newCacheKey();
    await store.add(key, point(NOW - 40 * DAY), balances);
    await store.add(key, point(NOW - 15 * MIN), balances);
    const [[wallet]] = await db.wallets();
    for (const [month, record] of await db.readAll(wallet)) {
      await db.replace(wallet, month, { ...record, rev: 'x', data: new Uint8Array(40) }, record.rev);
    }
    expect((await store.read(key)).points).toEqual([]);
    for (const t of days) await store.add(key, point(t), balances);
    expect(await times(store, key)).toEqual(days);
  });
});

describe('tidying up', () => {
  it('thins out the older months, once a day', async () => {
    const db = memoryHistoryDb();
    const key = newCacheKey();
    const store = createHistoryStore(db);
    const october = Date.UTC(2026, 9, 10);
    for (let i = 0; i < 12; i++) await store.add(key, point(october + i * 15 * MIN), balances);
    expect(await times(store, key)).toHaveLength(12);
    await store.add(key, point(october + 80 * DAY), balances);
    // one left of that day
    expect(await times(store, key)).toEqual([october + 11 * 15 * MIN, october + 80 * DAY]);
    const readAll = vi.spyOn(db, 'readAll');
    await store.add(key, point(october + 80 * DAY + 15 * MIN), balances);
    expect(readAll).not.toHaveBeenCalled();
  });

  it('keeps the histories of the last wallets on the device only', async () => {
    const db = memoryHistoryDb();
    const keys = Array.from({ length: WALLETS_KEPT + 2 }, newCacheKey);
    let t = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => (t += MIN));
    for (const [i, key] of keys.entries()) await createHistoryStore(db).add(key, point(NOW + i * MIN), balances);
    const store = createHistoryStore(db);
    const left = await Promise.all(keys.map(async (k) => (await store.read(k)).points.length));
    expect(left).toEqual([0, 0, ...Array(WALLETS_KEPT).fill(1)]);
    // the wallet from before comes back: its history goes on
    await createHistoryStore(db).add(keys[2], point(NOW + DAY), balances);
    expect(await times(store, keys[2])).toEqual([NOW + 2 * MIN, NOW + DAY]);
  });

  it("goes by a server's time, not the device's, which may be far off", async () => {
    const db = memoryHistoryDb();
    const [mine, late, ...others] = Array.from({ length: WALLETS_KEPT + 2 }, newCacheKey);
    for (const [i, key] of others.entries()) await createHistoryStore(db).add(key, point(NOW - DAY + i * MIN), balances);
    vi.spyOn(Date, 'now').mockReturnValue(NOW - 365 * DAY); // the device's clock is a year behind
    await createHistoryStore(db).add(mine, point(NOW), balances);
    await createHistoryStore(db).add(mine, unsure(NOW - 365 * DAY), balances); // no server answered then
    await createHistoryStore(db).add(late, point(NOW + MIN), balances);
    const store = createHistoryStore(db);
    const left = await Promise.all([mine, late, ...others].map(async (k) => (await store.read(k)).points.length));
    expect(left).toEqual([2, 1, 0, 0, ...Array(WALLETS_KEPT - 2).fill(1)]); // the two oldest others went
  });

  it("doesn't drop a wallet used every day where no server ever answers", async () => {
    const db = memoryHistoryDb();
    const [mine, ...others] = Array.from({ length: WALLETS_KEPT + 1 }, newCacheKey);
    const now = vi.spyOn(Date, 'now').mockReturnValue(NOW - 30 * DAY);
    await createHistoryStore(db).add(mine, unsure(NOW - 30 * DAY), balances); // a month ago
    for (const [i, key] of others.slice(0, -1).entries()) await createHistoryStore(db).add(key, point(NOW - 2 * DAY + i * MIN), balances);
    now.mockReturnValue(NOW);
    await createHistoryStore(db).add(mine, unsure(NOW), balances); // and today
    await createHistoryStore(db).add(others[others.length - 1], point(NOW + MIN), balances);
    expect((await createHistoryStore(db).read(mine)).points).toHaveLength(2);
  });

  it("drops them by a point at the device's time too (no server may ever answer)", async () => {
    const db = memoryHistoryDb();
    const keys = Array.from({ length: WALLETS_KEPT + 1 }, newCacheKey);
    let t = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => (t += MIN));
    for (const key of keys) await createHistoryStore(db).add(key, unsure(NOW), balances);
    const store = createHistoryStore(db);
    const left = await Promise.all(keys.map(async (k) => (await store.read(k)).points.length));
    expect(left).toEqual([0, ...Array(WALLETS_KEPT).fill(1)]);
  });
});
