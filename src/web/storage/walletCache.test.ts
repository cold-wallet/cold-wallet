import { act, renderHook, waitFor } from '@testing-library/react';
import useWalletCache, { decryptCached, encryptCached, importCacheKey } from './walletCache';
import InMemoryStorage from './InMemoryStorage';
import { isCacheKey, newCacheKey } from '../../core/utils/cacheKey';
import { expectLogs } from '../../testLogs';

expectLogs(/^storage: could not use the wallet cache key /);

interface Balances { BTC: string }

/** the hook as ColdWallet uses it: two values read through the wallet's store */
function useStore(storage: Storage, cacheKey: string | null, owner: string | null = 'w1') {
  const cache = useWalletCache(storage, cacheKey, owner);
  const [binance, setBinance] = cache.storage.createStorageNullable<Balances>('binanceUserData');
  const [ccxt, setCcxt] = cache.storage.createStorage<Record<string, string[]>>('ccxtUserData', () => ({}));
  return { ready: cache.ready, clear: cache.clear, binance, setBinance, ccxt, setCcxt };
}

const open = (storage: Storage, cacheKey: string | null) =>
  renderHook(({ k }) => useStore(storage, k), { initialProps: { k: cacheKey } });

/** what is stored under `name`, decrypted with `cacheKey` */
async function stored(storage: Storage, cacheKey: string, name: string) {
  return decryptCached(await importCacheKey(cacheKey), name, storage.getItem(name) ?? '');
}

describe('walletCache', () => {
  it('saves values encrypted: nothing of them is readable in storage', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const { result } = open(storage, key);
    await waitFor(() => expect(result.current.ready).toBe(true));

    act(() => result.current.setBinance({ BTC: '0.75' }));
    await waitFor(() => expect(storage.getItem('binanceUserData')).toMatch(/^cwc1\./));
    expect(storage.getItem('binanceUserData')).not.toContain('BTC');
    expect(storage.getItem('binanceUserData')).not.toContain('0.75');
    expect(await stored(storage, key, 'binanceUserData')).toEqual({ BTC: '0.75' });
  });

  it('reads the saved values back once the same key comes again (unlocked again)', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const k = await importCacheKey(key);
    storage.setItem('binanceUserData', await encryptCached(k, 'binanceUserData', { BTC: '1' }));
    storage.setItem('ccxtUserData', await encryptCached(k, 'ccxtUserData', { kraken: ['ETH'] }));

    const { result } = open(storage, key);
    expect(result.current.binance).toBeNull(); // not before the key is read
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toEqual({ BTC: '1' });
    expect(result.current.ccxt).toEqual({ kraken: ['ETH'] });
  });

  it('a locked wallet (no key) shows nothing saved and writes nothing', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const { result, rerender } = open(storage, key);
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setBinance({ BTC: '2' }));
    await waitFor(() => expect(storage.getItem('binanceUserData')).not.toBeNull());
    const saved = storage.getItem('binanceUserData');

    rerender({ k: null });
    expect(result.current.ready).toBe(false);
    expect(result.current.binance).toBeNull();
    expect(result.current.ccxt).toEqual({});
    await act(() => Promise.resolve());
    expect(storage.getItem('binanceUserData')).toBe(saved);

    rerender({ k: key });
    await waitFor(() => expect(result.current.binance).toEqual({ BTC: '2' }));
  });

  it("drops what another wallet saved: it doesn't open with this key", async () => {
    const storage = new InMemoryStorage();
    const other = await importCacheKey(newCacheKey());
    storage.setItem('binanceUserData', await encryptCached(other, 'binanceUserData', { BTC: '9' }));

    const { result } = open(storage, newCacheKey());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toBeNull();
    expect(storage.getItem('binanceUserData')).toBeNull();
  });

  it('a value saved under another name does not open there', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const k = await importCacheKey(key);
    storage.setItem('binanceUserData', await encryptCached(k, 'okxUserData', { BTC: '3' }));

    const { result } = open(storage, key);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toBeNull();
  });

  it('takes over balances an earlier version saved in plain JSON, and saves them encrypted', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('ccxtUserData', JSON.stringify({ kraken: ['BTC'] }));
    const key = newCacheKey();

    const { result } = open(storage, key);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.ccxt).toEqual({ kraken: ['BTC'] });
    await waitFor(() => expect(storage.getItem('ccxtUserData')).toMatch(/^cwc1\./));
    expect(await stored(storage, key, 'ccxtUserData')).toEqual({ kraken: ['BTC'] });
  });

  it('a value cleared before the key is read stays cleared (a wallet replaced the old one)', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('ccxtUserData', JSON.stringify({ kraken: ['BTC'] }));
    const { result, rerender } = open(storage, null);

    act(() => result.current.clear());
    expect(storage.getItem('ccxtUserData')).toBeNull();
    rerender({ k: newCacheKey() });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.ccxt).toEqual({});
  });

  it('a value set while the key is being read is kept, shown and saved', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const k = await importCacheKey(key);
    storage.setItem('binanceUserData', await encryptCached(k, 'binanceUserData', { BTC: 'old' }));

    const { result } = open(storage, key);
    act(() => result.current.setBinance({ BTC: 'new' })); // before the read finished
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toEqual({ BTC: 'new' });
    await waitFor(async () => expect(await stored(storage, key, 'binanceUserData')).toEqual({ BTC: 'new' }));
  });

  it('setting null removes the saved value; a functional update sees the latest value', async () => {
    const storage = new InMemoryStorage();
    const { result } = open(storage, newCacheKey());
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => {
      result.current.setCcxt((d) => ({ ...d, kraken: ['BTC'] }));
      result.current.setCcxt((d) => ({ ...d, bybit: ['ETH'] }));
    });
    expect(result.current.ccxt).toEqual({ kraken: ['BTC'], bybit: ['ETH'] });

    act(() => result.current.setBinance({ BTC: '1' }));
    await waitFor(() => expect(storage.getItem('binanceUserData')).not.toBeNull());
    act(() => result.current.setBinance(null));
    expect(storage.getItem('binanceUserData')).toBeNull();
    await act(() => Promise.resolve()); // the earlier write, still encrypting, doesn't bring it back
    expect(storage.getItem('binanceUserData')).toBeNull();
  });

  it('a write still being encrypted when the wallet locks is not saved', async () => {
    const storage = new InMemoryStorage();
    const key = newCacheKey();
    const { result, rerender } = open(storage, key);
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setBinance({ BTC: '5' }));
    rerender({ k: null });
    await act(() => Promise.resolve());
    expect(storage.getItem('binanceUserData')).toBeNull();
  });

  it('clearing while locked removes what is saved, also in plain text (a new wallet replaces a locked one)', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('binanceUserData', JSON.stringify({ BTC: '4' }));
    const { result, rerender } = open(storage, null);
    expect(result.current.binance).toBeNull(); // locked: nothing read, it only looks empty

    act(() => result.current.clear());
    expect(storage.getItem('binanceUserData')).toBeNull();
    rerender({ k: newCacheKey() });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toBeNull();
  });

  describe('a locked wallet doesn\'t change', () => {
    /** an open wallet with both values saved */
    async function saved() {
      const storage = new InMemoryStorage();
      const key = newCacheKey();
      const view = open(storage, key);
      await waitFor(() => expect(view.result.current.ready).toBe(true));
      act(() => { view.result.current.setBinance({ BTC: '1' }); view.result.current.setCcxt({ kraken: ['ETH'] }); });
      await waitFor(() => { expect(storage.getItem('binanceUserData')).not.toBeNull(); expect(storage.getItem('ccxtUserData')).not.toBeNull(); });
      const both = () => [storage.getItem('binanceUserData'), storage.getItem('ccxtUserData')];
      return { ...view, storage, key, both, before: both() };
    }
    const answers = (w: ReturnType<typeof useStore>) => act(() => {
      w.setBinance({ BTC: '99' });
      w.setBinance(null);
      w.setCcxt((d) => ({ ...d, bybit: ['SOL'] }));
      w.setCcxt({});
    });

    it('by an answer to what was asked while it was open, nor by anything set once it is locked', async () => {
      const { result, rerender, key, both, before } = await saved();
      const whileOpen = result.current;
      rerender({ k: null });
      answers(whileOpen);
      answers(result.current);
      await act(() => Promise.resolve());
      expect(both()).toEqual(before);
      rerender({ k: key });
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(result.current.binance).toEqual({ BTC: '1' });
      expect(result.current.ccxt).toEqual({ kraken: ['ETH'] });
    });

    it('opened again, or another one open, it doesn\'t take a late answer from before either', async () => {
      for (const another of [false, true]) {
        const { result, rerender, key } = await saved();
        const whileOpen = result.current;
        rerender({ k: null });
        rerender({ k: another ? newCacheKey() : key });
        await waitFor(() => expect(result.current.ready).toBe(true));
        answers(whileOpen);
        expect(result.current.binance).toEqual(another ? null : { BTC: '1' });
        expect(result.current.ccxt).toEqual(another ? {} : { kraken: ['ETH'] });
        act(() => result.current.setBinance({ BTC: '2' })); // (its own answers do land)
        expect(result.current.binance).toEqual({ BTC: '2' });
      }
    });

    it('what the demo shows in memory leaves it as it is', async () => {
      const { result, rerender, both, before } = await saved();
      rerender({ k: null });
      act(() => result.current.setBinance({ BTC: 'demo' }));
      expect(result.current.binance).toEqual({ BTC: 'demo' });
      expect(both()).toEqual(before);
    });

    it('but is cleared for another wallet, locked or open: nothing on its way comes back', async () => {
      for (const locked of [false, true]) {
        const { result, rerender, both } = await saved();
        const before = result.current;
        act(() => before.setBinance({ BTC: '3' })); // (still being encrypted)
        if (locked) rerender({ k: null });
        act(() => result.current.clear());
        answers(before);
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(both()).toEqual([null, null]);
        expect(result.current.binance).toBeNull();
        expect(result.current.ccxt).toEqual({});
        act(() => result.current.setCcxt({ bybit: ['SOL'] }));
        expect(result.current.ccxt).toEqual({ bybit: ['SOL'] });
      }
    });
  });

  it('a key the browser cannot use: ready anyway, values in memory only', async () => {
    const storage = new InMemoryStorage();
    storage.setItem('binanceUserData', JSON.stringify({ BTC: '6' }));
    const { result } = open(storage, 'AAAA');
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toBeNull();
    act(() => result.current.setBinance({ BTC: '7' }));
    expect(result.current.binance).toEqual({ BTC: '7' });
    await act(() => Promise.resolve());
    expect(storage.getItem('binanceUserData')).toBeNull();
  });

  it('the same wallet with a new key (from another tab) saves its values again with that key', async () => {
    const storage = new InMemoryStorage();
    const first = newCacheKey();
    const second = newCacheKey();
    const { result, rerender } = open(storage, first);
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setBinance({ BTC: '8' }));
    await waitFor(() => expect(storage.getItem('binanceUserData')).not.toBeNull());

    rerender({ k: second });
    await waitFor(() => expect(result.current.binance).toEqual({ BTC: '8' }));
    await waitFor(async () => expect(await stored(storage, second, 'binanceUserData')).toEqual({ BTC: '8' }));
  });

  it("another wallet's key doesn't take over the values of the one before", async () => {
    const storage = new InMemoryStorage();
    const { result, rerender } = renderHook(({ k, o }) => useStore(storage, k, o), { initialProps: { k: newCacheKey(), o: 'w1' } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setBinance({ BTC: '9' }));
    await waitFor(() => expect(storage.getItem('binanceUserData')).not.toBeNull());

    rerender({ k: newCacheKey(), o: 'w2' });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.binance).toBeNull();
    expect(storage.getItem('binanceUserData')).toBeNull(); // the first wallet's copy doesn't open: removed
  });
});

describe('isCacheKey', () => {
  it('accepts a key made by newCacheKey and nothing else', () => {
    expect(isCacheKey(newCacheKey())).toBe(true);
    expect(isCacheKey('AAAA')).toBe(false);
    expect(isCacheKey(42)).toBe(false);
    expect(isCacheKey(undefined)).toBe(false);
    expect(isCacheKey('!'.repeat(43) + '=')).toBe(false);
  });
});
