import { assetSym, glyphWidth, holdingName, wordIndexOf } from './visual';

describe('assetSym', () => {
  it('keeps short tickers as they are, punctuation included', () => {
    expect(assetSym('weth')).toBe('WETH');
    expect(assetSym('USD+')).toBe('USD+'); // must not read as USD
    expect(assetSym('ETH+')).toBe('ETH+');
    expect(assetSym('1INCH')).toBe('1IN');
  });
  it('builds the chip label from letters and digits of long / punctuated tickers', () => {
    expect(assetSym('1-COIN-CAN-CHANGE-YOUR-LIFE')).toBe('1CO');
    expect(assetSym('DOG•GO•TO•THE•MOON')).toBe('DOG');
    expect(assetSym('COLOREDBITCOIN (ARC20)')).toBe('COL');
    expect(assetSym('PIRATECOIN☠')).toBe('PIR');
    expect(assetSym('山野万里 你是我藏在微风里的欢喜')).toBe('山野万');
    expect(assetSym('( ͡° ͜ʖ ͡°)')).toBe('ʖ'); // the only letter; no stray combining marks
  });
  it('falls back to symbols, never splitting an astral character', () => {
    expect(assetSym('🐸🐸🐸🐸🐸')).toBe('🐸🐸🐸');
  });
});

describe('glyphWidth', () => {
  it('weights wide glyphs and ignores combining marks', () => {
    expect(glyphWidth('ETH')).toBe(3);
    expect(glyphWidth('山野万')).toBeCloseTo(4.8);
    expect(glyphWidth('( ͡')).toBe(2); // the combining ͡ takes no width
  });
});

describe('holdingName', () => {
  it('puts the currency first when the name does not have it', () => {
    expect(holdingName('amount', 'USD')).toBe('USD amount');
    expect(holdingName('депозит monobank', 'UAH')).toBe('UAH депозит monobank');
  });
  it('keeps a name that already has its currency, anywhere in it, once', () => {
    expect(holdingName('USDC Futures USD-M', 'USDC')).toBe('USDC Futures USD-M');
    expect(holdingName('Cash usd', 'USD')).toBe('Cash usd');
  });
  it('does not take a longer word for the currency', () => {
    expect(holdingName('USDT savings', 'USD')).toBe('USD USDT savings');
  });
  it('shortens addresses as the list does', () => {
    expect(holdingName('USDT Ethereum 0x4520f2a1b2c3d4e5f6a7b8c9d0e1f2a3b4b67a8e', 'USDT'))
      .toBe('USDT Ethereum 0x4520f2…b67a8e');
  });
});

describe('wordIndexOf', () => {
  it('finds a word of its own, ignoring case, and skips it inside longer words', () => {
    expect(wordIndexOf('USDT USD', 'usd')).toBe(5);
    expect(wordIndexOf('USDC.e', 'USDC')).toBe(0);
    expect(wordIndexOf('USDT', 'USD')).toBe(-1);
    expect(wordIndexOf('anything', '')).toBe(-1);
  });
});
