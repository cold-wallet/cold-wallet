import { assetSource, assetSym, currencyFullName, glyphWidth, historySource, holdingName, isLongCode, isManual, nameWithAddress, rowName, shortAddress, sourceLabel, wordIndexOf } from './visual';
import AssetDTO, { AssetType } from '../domain/AssetDTO';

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

describe('rowName', () => {
  it('drops the currency every source puts in front, the amount beside it shows it', () => {
    expect(rowName('UAH fop', 'UAH')).toBe('fop');
    expect(rowName('UAH 444111******1236 eAid', 'UAH')).toBe('444111******1236 eAid');
    expect(rowName('BTC Margin Cross', 'BTC')).toBe('Margin Cross');
    expect(rowName('usdt - savings', 'USDT')).toBe('savings');
    expect(rowName('BTC-cold', 'BTC')).toBe('cold');
    expect(rowName('BTC: cold', 'BTC')).toBe('cold');
  });
  it("keeps a mark that starts the user's own text after the currency", () => {
    expect(rowName('UAH .NET course', 'UAH')).toBe('.NET course');
    expect(rowName('UAH /repairs', 'UAH')).toBe('/repairs');
  });
  it('keeps a long ticker in the name: the amount shows only its start', () => {
    expect(rowName('USDCARBITRUM Spot', 'USDCARBITRUM')).toBe('USDCARBITRUM Spot');
    expect(rowName('USDC.E Spot', 'USDC.E')).toBe('Spot');
  });
  it('keeps a name the currency is not in front of, or is only part of a word of', () => {
    expect(rowName('Cash USD', 'USD')).toBe('Cash USD');
    expect(rowName('USDT savings', 'USD')).toBe('USDT savings');
  });
  it('shortens long addresses, as the list did', () => {
    expect(rowName('USDC Base 0x4520f2a1b2c3d4e5f6a7b8c9d0e1f2a3b4b67a8e', 'USDC')).toBe('Base 0x4520f2…b67a8e');
  });
  it("shows the coin's full name when the name says nothing past the currency, else the code", () => {
    expect(rowName('BTC', 'BTC', 'Bitcoin')).toBe('Bitcoin');
    expect(rowName('BTC amount', 'BTC', 'Bitcoin')).toBe('Bitcoin');
    expect(rowName('ETH', 'ETH')).toBe('ETH');
    expect(rowName('XYZ ', 'XYZ', '  ')).toBe('XYZ');
  });
});

describe('currencyFullName', () => {
  it('names a fiat currency from the ISO list and a coin from the CoinGecko one', () => {
    expect(currencyFullName('UAH', 'fiat')).toBe('Ukrainian hryvnia');
    expect(currencyFullName('btc', 'crypto', { BTC: { name: 'Bitcoin' } })).toBe('Bitcoin');
  });
  it("goes by the holding's kind: a coin whose ticker is also a fiat code isn't named as the fiat", () => {
    expect(currencyFullName('BOB', 'crypto', { BOB: { name: 'Build on Bitcoin' } })).toBe('Build on Bitcoin');
    expect(currencyFullName('BOB', 'crypto', {})).toBeUndefined();
  });
  it('has none for a coin the list does not have (or before it loads), nor for what only an object has', () => {
    expect(currencyFullName('XYZ', 'crypto', null)).toBeUndefined();
    expect(currencyFullName('XYZ', 'crypto', { BTC: { name: 'Bitcoin' } })).toBeUndefined();
    expect(currencyFullName('constructor', 'crypto', {})).toBeUndefined();
    expect(currencyFullName('constructor', 'fiat')).toBeUndefined();
  });
});

describe('isLongCode', () => {
  it('marks tickers the amount may cut short (more than 10 characters)', () => {
    expect(isLongCode('USDCARBITRUM')).toBe(true);
    expect(isLongCode('USDC.E')).toBe(false);
    expect(isLongCode('ABCDEFGHIJ')).toBe(false);
  });
});

describe('the source of a balance read from an address', () => {
  const A = '0x00000000000000000000000000000000000000ab';
  const read = (metaMask: boolean, addressName?: string) => Object.assign(
    new AssetDTO(`metamask ETH Ethereum ${A}`, 'ETH', '1', `ETH Ethereum ${A}`, 8, AssetType.crypto, false, false, false, false, null, metaMask),
    { address: A, addressName });
  it('is MetaMask where MetaMask counts it, else the address, by its name or shortened', () => {
    expect(assetSource(read(true, 'Main'))).toMatchObject({ key: 'metamask', label: 'MetaMask' });
    expect(assetSource(read(false, 'Main'))).toMatchObject({ key: `address:${A}`, label: 'Main', icon: null });
    expect(assetSource(read(false))).toMatchObject({ key: `address:${A}`, label: '0x0000…00ab' });
    expect(sourceLabel(`address:${A}`)).toBe('0x0000…00ab');
  });
  it('is the address in the history, MetaMask\'s too: nothing there moves when MetaMask is locked or off', () => {
    expect(historySource(read(true))).toBe(`address:${A}`);
    expect(historySource(read(false))).toBe(`address:${A}`);
    const cash = new AssetDTO('c1', 'USD', '5', 'Cash', 2, AssetType.fiat);
    expect(historySource(cash)).toBe('manual');
  });
  it('is never Cash / Manual', () => {
    expect(isManual(read(false))).toBe(false);
    expect(isManual(read(true))).toBe(false);
  });
});

describe('the name of a holding on an address', () => {
  const address = '0x00000000000000000000000000000000000000aa';
  const held = (addressName: string | undefined, metaMask: boolean) => Object.assign(
    new AssetDTO('metamask ETH Base ' + address, 'ETH', '1', 'ETH Base ' + address.toUpperCase().replace('0X', '0x'), 8, AssetType.crypto,
      false, false, false, false, null, metaMask), { address, addressName });

  it('calls the address as the user does; under its own heading, not at all', () => {
    expect(nameWithAddress(held('Main $&', true))).toBe('ETH Base Main $&');
    expect(nameWithAddress(held('Main', true), true)).toBe('ETH Base Main'); // (MetaMask's heading doesn't say which)
    expect(nameWithAddress(held('Main', false), true)).toBe('ETH Base');
    expect(nameWithAddress(held(shortAddress(address), false))).toBe('ETH Base 0x' + 'AA'.padStart(40, '0'));
    expect(nameWithAddress(new AssetDTO('a', 'ETH', '1', 'Ledger', 8, AssetType.crypto))).toBe('Ledger');
  });
});
