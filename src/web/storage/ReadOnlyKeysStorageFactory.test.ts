import { act, renderHook } from '@testing-library/react';
import ReadOnlyKeysStorageFactory from './ReadOnlyKeysStorageFactory';
import StorageRepositoryFactory from './StorageRepositoryFactory';
import InMemoryStorage from './InMemoryStorage';

function shared() {
  const storage = new InMemoryStorage();
  const [repo, nullable] = StorageRepositoryFactory(storage);
  return { storage, base: { createStorage: repo, createStorageNullable: nullable } };
}

describe('a store that leaves some keys as they are', () => {
  it('reads a kept key once and never writes it, not even on the first render', () => {
    const { storage, base } = shared();
    storage.setItem('coinGeckoPrices', JSON.stringify({ btc: { usd: 1 } }));
    const factory = ReadOnlyKeysStorageFactory(base, storage, ['coinGeckoPrices']);
    const { result } = renderHook(() => factory.createStorage<Record<string, unknown>>('coinGeckoPrices', () => ({})));
    expect(result.current[0]).toEqual({ btc: { usd: 1 } });
    act(() => result.current[1]({ eth: { usd: 2 } }));
    expect(result.current[0]).toEqual({ eth: { usd: 2 } });
    expect(storage.getItem('coinGeckoPrices')).toBe(JSON.stringify({ btc: { usd: 1 } }));
  });

  it('creates nothing for a kept key that was never saved', () => {
    const { storage, base } = shared();
    const factory = ReadOnlyKeysStorageFactory(base, storage, ['coinGeckoPrices']);
    renderHook(() => factory.createStorage('coinGeckoPrices', () => ({})));
    expect(storage.getItem('coinGeckoPrices')).toBeNull();
  });

  it('shares every other key as before', () => {
    const { storage, base } = shared();
    const factory = ReadOnlyKeysStorageFactory(base, storage, ['coinGeckoPrices']);
    const { result } = renderHook(() => factory.createStorageNullable<string[]>('binancePrices'));
    act(() => result.current[1](['x']));
    expect(storage.getItem('binancePrices')).toBe(JSON.stringify(['x']));
  });
});
