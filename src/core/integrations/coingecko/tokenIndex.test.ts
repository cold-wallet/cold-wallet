import { buildTokenIndex, indexedToken, sameAsset } from './tokenIndex';
import CoinGeckoCurrencyResponse from './CoinGeckoCurrencyResponse';

const c = (id: string, symbol: string, platforms?: { [p: string]: string }) => ({ id, symbol, name: id, platforms }) as CoinGeckoCurrencyResponse;
const A = (n: number) => `0x${String(n).padStart(40, '0')}`;

// as on CoinGecko: WETH on Ethereum is the coin the directory keeps; its copies elsewhere are coins of their own
const weth = c('weth', 'weth', { ethereum: A(1) });
const wethPolygon = c('polygon-pos-bridged-weth-polygon-pos', 'weth', { 'polygon-pos': A(2) });
const wethPolygonOther = c('some-other-weth', 'weth', { 'polygon-pos': A(3), base: A(4) });
const wethOnEthereumToo = c('weth-impostor', 'weth', { ethereum: A(5) });
const solanaOnly = c('solana-weth', 'weth', { solana: 'So1aNa' });
const directory = { WETH: weth };

describe('contracts of the coins the directory leaves out', () => {
  const index = buildTokenIndex([weth, wethPolygon, wethPolygonOther, wethOnEthereumToo, solanaOnly], directory);

  it('names a copy on another chain under its symbol, with its own coin id', () => {
    expect(indexedToken(index, 137, 'WETH')).toEqual({ token: A(2), coinId: 'polygon-pos-bridged-weth-polygon-pos' });
    expect(indexedToken(index, 8453, 'WETH')).toEqual({ token: A(4), coinId: 'some-other-weth' });
  });

  it('keeps one per symbol and chain, and none where the directory coin already has a contract', () => {
    expect(index['137']).toEqual({ WETH: [A(2), 'polygon-pos-bridged-weth-polygon-pos'] }); // the first listed
    expect(index['1']).toBeUndefined();
  });

  it('leaves out chains the token search does not query and malformed addresses', () => {
    expect(buildTokenIndex([c('x', 'x', { solana: 'So1aNa', 'polygon-pos': '0x12' })], {})).toEqual({});
  });

  it('answers nothing for an unknown token or a missing index', () => {
    expect(indexedToken(index, 137, 'NOPE')).toBeNull();
    expect(indexedToken(null, 137, 'WETH')).toBeNull();
  });
});

describe('is a left-out coin the same asset as the directory coin of its symbol?', () => {
  it('yes for a copy priced like it', () => {
    expect(sameAsset({ weth: 3000, copy: 2995 }, 'copy', 'weth')).toBe(true);
  });
  it('no for another coin that took the symbol, or one without a price', () => {
    expect(sameAsset({ bitcoin: 90000, 'big-tom-coin': 0.002 }, 'big-tom-coin', 'bitcoin')).toBe(false);
    expect(sameAsset({ bitcoin: 90000 }, 'big-tom-coin', 'bitcoin')).toBe(false);
  });
  it("can't tell while the directory coin has no price", () => {
    expect(sameAsset({ copy: 2995 }, 'copy', 'weth')).toBeUndefined();
  });
});
