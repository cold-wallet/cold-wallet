import AssetDTO, { AssetType, METAMASK_WALLET, type BrowserWallet } from '../domain/AssetDTO';
import { sourceNames as namesOf } from './sourceNames';

const address = (n: string) => '0x' + n.padStart(40, '0');
const [A, B, C, D] = ['aa', 'bb', 'cc', 'dd'].map(address);
const key = (a: string) => `address:${a}`;
const scope = (a: string) => `address:${a}/metamask USDC Polygon ${a}`;
const held = (a: string, metaMask: boolean) => Object.assign(
  new AssetDTO(`metamask USDC Polygon ${a}`, 'USDC', '1', `USDC Polygon ${a}`, 8, AssetType.crypto, false, false, false, false, null, metaMask),
  { address: a });
/** the names with these addresses under MetaMask */
const sourceNames = (metaMask: string[], names: ReadonlyMap<string, string>, assets: AssetDTO[]) =>
  namesOf(new Map(metaMask.map((k) => [k, METAMASK_WALLET])), names, assets);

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

  it('is not all of MetaMask where only its address that holds nothing is missing', () => {
    const names = sourceNames([key(A), key(D)], new Map(), [held(A, true)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask');
    // (what A holds is there)
    expect(names.ofSources([key(D)])).toEqual(['MetaMask 0x0000…00dd']);
    expect(names.ofSources([key(A)])).toEqual(['MetaMask']);
    // (nothing held at all: there is nothing to tell apart)
    expect(sourceNames([key(D)], new Map(), []).ofSources([key(D)])).toEqual(['MetaMask']);
  });

  it('says which of MetaMask\'s addresses a part of it is of, where several hold something', () => {
    const several = sourceNames([key(A), key(B)], new Map(), [held(A, true), held(B, true), held(C, false)]);
    expect(several.ofPart(scope(A))).toBe('0x0000…00aa · USDC on Polygon');
    expect(several.ofPart(scope(C))).toBe('USDC on Polygon');
    expect(several.ofPart('binance/spot')).toBe('Spot');
    expect(sourceNames([key(A), key(D)], new Map(), [held(A, true)]).ofPart(scope(A))).toBe('USDC on Polygon');
  });

  it('is the name the user gave MetaMask\'s address, beside it, where it has to be told', () => {
    const names = sourceNames([key(A), key(B)], new Map([[key(A), 'Main']]), [held(A, true), held(B, true)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask Main');
    expect(names.ofScope(scope(B))).toBe('MetaMask 0x0000…00bb');
    expect(names.ofPart(scope(A))).toBe('Main · USDC on Polygon');
    expect(sourceNames([key(A)], new Map([[key(A), 'Main']]), [held(A, true)]).ofScope(scope(A))).toBe('MetaMask');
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
    expect(names.ofSources(['metamask', 'okx', 'ccxt:kraken'])).toEqual(['MetaMask', 'OKX', 'Kraken']);
  });
});

describe('with another wallet in the browser beside MetaMask', () => {
  const rabby: BrowserWallet = { key: 'wallet:io.rabby', name: 'Rabby' };
  const inRabby = (a: string) => Object.assign(held(a, false), { wallet: rabby });

  it('each is called by its own name, and says which of its addresses only where it has several itself', () => {
    const names = namesOf(new Map([[key(A), METAMASK_WALLET], [key(B), rabby], [key(C), rabby]]), new Map([[key(B), 'Main']]),
      [held(A, true), inRabby(B), inRabby(C), held(D, false)]);
    expect(names.ofScope(scope(A))).toBe('MetaMask');
    expect(names.ofScope(scope(B))).toBe('Rabby Main');
    expect(names.ofScope(scope(C))).toBe('Rabby 0x0000…00cc');
    expect(names.ofPart(scope(A))).toBe('USDC on Polygon');
    expect(names.ofPart(scope(B))).toBe('Main · USDC on Polygon');
  });

  it('all of one wallet\'s addresses are that wallet, whatever is missing of the other', () => {
    const names = namesOf(new Map(), new Map(), [held(A, true), held(D, true), inRabby(B), inRabby(C)]);
    expect(names.ofSources([key(B), key(C)])).toEqual(['Rabby']);
    expect(names.ofSources([key(A), key(B), key(C)])).toEqual(['MetaMask 0x0000…00aa', 'Rabby']);
    expect(names.ofSources([key(A), key(D), key(B)])).toEqual(['MetaMask', 'Rabby 0x0000…00bb']);
  });
});
