import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { sourceNames } from './sourceNames';

const address = (n: string) => '0x' + n.padStart(40, '0');
const [A, B, C, D] = ['aa', 'bb', 'cc', 'dd'].map(address);
const key = (a: string) => `address:${a}`;
const scope = (a: string) => `address:${a}/metamask USDC Polygon ${a}`;
const held = (a: string, metaMask: boolean) => Object.assign(
  new AssetDTO(`metamask USDC Polygon ${a}`, 'USDC', '1', `USDC Polygon ${a}`, 8, AssetType.crypto, false, false, false, false, null, metaMask),
  { address: a });

describe('what the tooltips call a source', () => {
  it('is MetaMask for the address it counts, as on the dashboard', () => {
    const names = sourceNames([key(A)], new Map(), [held(A, true)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask');
    expect(names.ofSources(['manual', key(A)])).toEqual(['Cash / Manual', 'MetaMask']);
  });

  it('says which of MetaMask\'s addresses, where several hold something; all of them are MetaMask', () => {
    // (D is MetaMask\'s too, and holds nothing)
    const names = sourceNames([key(A), key(B), key(D)], new Map(), [held(A, true), held(B, true), held(C, false)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask 0x0000…00aa');
    expect(names.ofSources([key(B)])).toEqual(['MetaMask 0x0000…00bb']);
    expect(names.ofSources([key(A), key(B), key(C)])).toEqual(['MetaMask', '0x0000…00cc']);
    expect(names.ofSources([key(D), key(A), key(B)])).toEqual(['MetaMask']);
  });

  it('is not taken for several where only one holds something', () => {
    const names = sourceNames([key(A), key(D)], new Map(), [held(A, true)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask');
    expect(names.ofSources([key(D)])).toEqual(['MetaMask']);
  });

  it('is an address\'s own name as the user gave it, or the address shortened', () => {
    const names = sourceNames([], new Map([[key(A), 'Main']]), [held(A, false), held(B, false)]);
    expect(names.ofScope(scope(A))).toBe('Main');
    expect(names.ofSources([key(A), key(B)])).toEqual(['Main', '0x0000…00bb']);
  });

  it('is the source\'s usual name for the rest, the demo\'s MetaMask and points saved before too', () => {
    const names = sourceNames(['metamask'], new Map(), []);
    expect(names.ofScope('metamask/metamask USDC Base 0xabc')).toBe('MetaMask');
    expect(names.ofScope('binance/spot')).toBe('Binance');
    expect(names.ofSources(['metamask', 'okx', 'ccxt:kraken'])).toEqual(['MetaMask', 'OKX', 'kraken']);
  });
});
