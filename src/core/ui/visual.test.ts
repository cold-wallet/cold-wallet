import { accountName, assetSource, assetSym, currencyFullName, holdingNetwork, holdingOwnName, holdingRowName, glyphWidth, historySource, holdingName, holdingTitle, pastHoldingTitle, isLongCode, isManual, isOwnGroup, nameWithAddress, rowName, shortAddress, sourceLabel, wordIndexOf } from './visual';
import AssetDTO, { AssetType, METAMASK_WALLET, type BrowserWallet } from '../domain/AssetDTO';

const RABBY: BrowserWallet = { key: 'wallet:io.rabby', name: 'Rabby' };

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
  it('names well-known coins its own way, before the list loads too, and drops a note at the end of the list\'s name', () => {
    const coins = { ETH: { name: 'Ethereum' }, USDT: { name: 'Tether' }, POL: { name: 'POL (ex-MATIC)' }, TON: { name: 'Gram (prev. Toncoin)' } };
    expect(['ETH', 'usdt', 'POL', 'TON'].map((c) => currencyFullName(c, 'crypto', coins))).toEqual(['Ether', 'Tether USD', 'Polygon', 'Gram']);
    expect(currencyFullName('USDC', 'crypto', null)).toBe('USD Coin');
    expect(currencyFullName('MATIC', 'crypto', { MATIC: { name: 'MATIC (migrated to POL)' } })).toBe('Polygon (MATIC)');
    expect(currencyFullName('X', 'crypto', { X: { name: '(X)' } })).toBe('(X)'); // (nothing but a note: kept)
    expect(currencyFullName('F', 'crypto', { F: { name: 'Foo (Bar (Baz))' } })).toBe('Foo (Bar (Baz))');
    expect(currencyFullName('F', 'crypto', { F: { name: 'Foo (Bar) Token (old)' } })).toBe('Foo (Bar) Token');
    expect(currencyFullName('ETH', 'fiat')).toBeUndefined(); // (a fiat code is never a coin's)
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

describe('the source of an exchange balance', () => {
  it('is called by the exchange\'s name, and known by its id', () => {
    const held = new AssetDTO('binanceus_BTC SPOT', 'BTC', '1', 'BTC SPOT', 8, AssetType.crypto, false, false, false, true, 'binanceus');
    expect(assetSource(held)).toMatchObject({ key: 'ccxt:binanceus', label: 'Binance.US', mark: 'B' });
    expect([sourceLabel('ccxt:binanceus'), sourceLabel('ccxt:kraken')]).toEqual(['Binance.US', 'Kraken']);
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

describe('a holding read from an address in its row', () => {
  const A = '0x00000000000000000000000000000000000000aa';
  const onAddress = (code: string, chain: string, chainId?: number) =>
    Object.assign(new AssetDTO(`metamask ${code} ${chain} ${A}`, code, '1', `${code} ${chain} ${A}`, 8, AssetType.crypto), { address: A, chainId });

  it('is named by its coin, or its code when that isn\'t known; one added by hand by its name, as before', () => {
    expect(holdingRowName(onAddress('XAUT', 'Ethereum', 1), 'XAUT', 'Tether Gold')).toBe('Tether Gold');
    expect(holdingRowName(onAddress('XAUT', 'Ethereum', 1), 'XAUT')).toBe('XAUT');
    expect(holdingRowName(new AssetDTO('b', 'BTC', '1', 'BTC cold', 8, AssetType.crypto), 'BTC', 'Bitcoin')).toBe('cold');
  });

  it('has its network for the badge on its icon, with the name its holdings have', () => {
    expect(holdingNetwork(onAddress('ETH', 'Base', 8453))).toEqual({ name: 'Base', icon: expect.stringMatching(/network\/base\.svg$/) });
    expect(holdingNetwork(onAddress('BNB', 'BNB Smart Chain', 56))?.name).toBe('BNB Smart Chain');
    expect(holdingNetwork(onAddress('ETH', 'Base'))).toBeUndefined();
    expect(holdingNetwork(onAddress('USDT', 'Tron', 728126428))).toEqual({ name: 'Tron', icon: expect.stringMatching(/network\/tron\.svg$/) });
    expect(holdingNetwork(onAddress('USDT', 'TON', -239))).toEqual({ name: 'TON', icon: expect.stringMatching(/network\/ton\.svg$/) });
    expect(holdingNetwork(new AssetDTO('b', 'BTC', '1', 'BTC Spot', 8, AssetType.crypto, true))).toBeUndefined();
  });

  it('WXDAI, which CoinGecko has no coin for, has a name of its own', () => {
    expect(currencyFullName('WXDAI', 'crypto', {})).toBe('Wrapped xDAI');
  });
});

describe('the networks an address\'s holdings are on', () => {
  it('each has its mark bundled, and a name', async () => {
    const { NATIVE_COINS } = await import('../integrations/metamask/nativeCoins');
    const { default: PLATFORM_CHAINID } = await import('../integrations/coingecko/platforms');
    // (the marks the icon build bundled: see build.mjs)
    const bundled = Object.keys(import.meta.glob('../../../public/asset-icons/network/*.svg'))
      .map((f) => f.replace(/^.*\/network\//, 'network/'));
    // every network searched: those with a coin of their own, and those tokens are looked for on
    const searched = [...new Set([...Object.keys(NATIVE_COINS).map(Number), ...Object.values(PLATFORM_CHAINID)])];
    expect(searched.length).toBeGreaterThanOrEqual(12);
    searched.forEach((chainId) => {
      const network = holdingNetwork(Object.assign(new AssetDTO('a', 'X', '1', 'X', 8, AssetType.crypto), { address: '0xaa', chainId }));
      expect(network?.name).toBeTruthy();
      const file = network?.icon?.replace(/^.*asset-icons\//, '');
      expect(bundled).toContain(file);
    });
  });
});

describe('a holding of an exchange in its row', () => {
  const at = (name: string, code: string, own: 'binance' | 'okx' | 'ccxt') =>
    new AssetDTO('x', code, '1', name, 8, AssetType.crypto, own === 'binance', false, own === 'okx', own === 'ccxt', own === 'ccxt' ? 'whitebit' : null);

  it('is named by its account, then its coin; by its code where the coin\'s name isn\'t known', () => {
    expect(holdingRowName(at('USDT SPOT', 'USDT', 'ccxt'), 'USDT', 'Tether USD')).toBe('Spot · Tether USD');
    expect(holdingRowName(at('WBT Hold', 'WBT', 'ccxt'), 'WBT', 'WhiteBIT Coin')).toBe('Hold · WhiteBIT Coin');
    expect(holdingRowName(at('USD Main', 'USD', 'ccxt'), 'USD')).toBe('Main · USD');
    expect(holdingRowName(at('BTC Earning Flexible 1.366%', 'BTC', 'binance'), 'BTC', 'Bitcoin')).toBe('Earning Flexible 1.366% · Bitcoin');
  });

  it('one named by its coin alone is named by the coin; a long ticker comes after its account too', () => {
    expect(holdingRowName(at('BTC', 'BTC', 'binance'), 'BTC', 'Bitcoin')).toBe('Bitcoin');
    expect(holdingRowName(at('VERYLONGTOKEN SPOT binance', 'VERYLONGTOKEN', 'binance'), 'VERYLONGTOKEN')).toBe('Spot · VERYLONGTOKEN');
    expect(holdingRowName(at('VERYLONGTOKEN SPOT binance', 'VERYLONGTOKEN', 'binance'), 'VERYLONGTOKEN', 'Very Long')).toBe('Spot · Very Long');
  });

  it('others keep the name they had', () => {
    expect(holdingRowName(new AssetDTO('m', 'UAH', '1', 'UAH fop', 2, AssetType.fiat, false, true), 'UAH', 'Ukrainian hryvnia')).toBe('fop');
    expect(holdingRowName(new AssetDTO('c', 'BTC', '1', 'BTC cold', 8, AssetType.crypto), 'BTC', 'Bitcoin')).toBe('cold');
  });
});

describe('a holding without its coin (the donut\'s centre, over its amount)', () => {
  const at = (name: string, code: string, own: 'binance' | 'ccxt') =>
    new AssetDTO('x', code, '1', name, 8, AssetType.crypto, own === 'binance', false, false, own === 'ccxt', own === 'ccxt' ? 'whitebit' : null);
  it('is an exchange\'s account, a holding\'s own name, nothing where its coin alone names it', () => {
    expect(holdingOwnName(at('USDT Futures USD-M', 'USDT', 'binance'), 'USDT')).toBe('Futures USD-M');
    expect(holdingOwnName(at('BTC SPOT binance', 'BTC', 'binance'), 'BTC')).toBe('Spot');
    expect(holdingOwnName(at('WBT Hold', 'WBT', 'ccxt'), 'WBT')).toBe('Hold');
    expect(holdingOwnName(at('BTC', 'BTC', 'binance'), 'BTC')).toBe('');
    expect(holdingOwnName(new AssetDTO('c', 'BTC', '1', 'BTC cold', 8, AssetType.crypto), 'BTC')).toBe('cold');
    expect(holdingOwnName(new AssetDTO('c', 'BTC', '1', 'BTC', 8, AssetType.crypto), 'BTC')).toBe('');
    const A = '0x00000000000000000000000000000000000000aa';
    expect(holdingOwnName(Object.assign(new AssetDTO(`metamask USDT Ethereum ${A}`, 'USDT', '1', `USDT Ethereum ${A}`, 6, AssetType.crypto), { address: A }), 'USDT')).toBe('');
  });
});

describe('a holding in the charts\' legends', () => {
  const A = '0x00000000000000000000000000000000000000aa';
  it('is named as its row is, with its source', () => {
    const spot = new AssetDTO('x', 'BTC', '1', 'BTC SPOT binance', 8, AssetType.crypto, true);
    expect(holdingTitle(spot, 'BTC', 'Bitcoin')).toBe('Spot · Bitcoin · Binance');
    const onAddress = Object.assign(new AssetDTO(`metamask XAUT Ethereum ${A}`, 'XAUT', '1', `XAUT Ethereum ${A}`, 6, AssetType.crypto),
      { address: A, addressName: 'main' });
    expect(holdingTitle(onAddress, 'XAUT', 'Tether Gold')).toBe('Tether Gold · main');
    expect(holdingTitle(new AssetDTO('c', 'BTC', '1', 'BTC cold', 8, AssetType.crypto), 'BTC', 'Bitcoin')).toBe('cold · Cash / Manual');
  });

  it('one not held any more too, by what the history recorded of it', () => {
    const none = new Map<string, string | undefined>();
    const nowhere = new Map<string, BrowserWallet>(); // (under no wallet in the browser)
    expect(pastHoldingTitle('binance BTC', { name: 'BTC SPOT binance', currency: 'BTC', source: 'binance' }, none, nowhere, 'Bitcoin'))
      .toBe('Spot · Bitcoin · Binance');
    expect(pastHoldingTitle('okx USDT', { name: 'USDT funding OKX', currency: 'USDT', source: 'okx' }, none, nowhere, 'Tether USD'))
      .toBe('Funding · Tether USD · OKX');
    expect(pastHoldingTitle('w', { name: 'USDT Hold', currency: 'USDT', source: 'ccxt:WhiteBIT' }, none, nowhere))
      .toBe('Hold · USDT · WhiteBIT');
    expect(pastHoldingTitle('m', { name: 'BTC cold', currency: 'BTC', source: 'manual' }, none, nowhere, 'Bitcoin')).toBe('cold · Cash / Manual');
    const id = `metamask XAUT Ethereum ${A}`, was = { name: `XAUT Ethereum ${A}`, currency: 'XAUT', source: `address:${A}` };
    expect(pastHoldingTitle(id, was, new Map([[A, 'main']]), nowhere, 'Tether Gold')).toBe('Tether Gold · main');
    expect(pastHoldingTitle(id, was, none, new Map([[`address:${A}`, METAMASK_WALLET]]))).toBe('XAUT · MetaMask');
    expect(pastHoldingTitle(id, was, new Map([[A, 'main']]), new Map([[`address:${A}`, RABBY]]))).toBe('XAUT · Rabby');
    // (a Tron address's: its name kept by the address as it is written)
    const tron = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    const usdt = { name: `USDT Tron ${tron}`, currency: 'USDT', source: `address:${tron.toLowerCase()}` };
    expect(pastHoldingTitle(`chain USDT Tron ${tron}`, usdt, new Map([[tron, 'Tron wallet']]), nowhere, 'Tether USD')).toBe('Tether USD · Tron wallet');
    expect(pastHoldingTitle(`chain USDT Tron ${tron}`, usdt, none, nowhere)).toBe('USDT · TR7NHq…Lj6t');
  });
});

describe('a stock', () => {
  const none = new Map<string, string | undefined>();
  const paper = (code: string, name: string) => new AssetDTO('s', code, '1', name, 8, AssetType.stock);
  // (a currency's code in front of a name says nothing new; a company's name often begins with its ticker)
  it('is called by its whole name, also where that begins with its ticker', () => {
    [['META', 'Meta Platforms'], ['JD', 'JD.com'], ['HUT', 'Hut 8'], ['SPACEX', 'SpaceX (Pre-IPO)'], ['UBER', 'Uber'], ['AAPL', 'Apple']].forEach(([code, name]) => {
      expect(holdingRowName(paper(code, name), code)).toBe(name);
      expect(holdingOwnName(paper(code, name), code)).toBe(name);
      expect(holdingTitle(paper(code, name), code)).toBe(`${name} · Cash / Manual`);
      expect(pastHoldingTitle('s', { name, currency: code, kind: 'stock', source: 'manual' }, none, new Map())).toBe(`${name} · Cash / Manual`);
    });
    expect(holdingRowName(paper('META', ' '), 'META')).toBe('META');
  });
});

describe('accountName', () => {
  it('leaves out the source the group\'s header names, in one case', () => {
    expect(['SPOT binance', 'spot OKX', 'funding OKX', 'on-chain earn OKX', 'sub OKX', 'SPOT', 'earn OKX'].map(accountName))
      .toEqual(['Spot', 'Spot', 'Funding', 'On-chain Earn', 'Sub-account', 'Spot', 'Earn']);
  });
  it('names some of Binance\'s as other exchanges do; keeps its rates, and those not known here', () => {
    expect(['Margin Cross', 'Margin Isolated', 'Staking Flexible DeFi', 'Staking Locked DeFi'].map(accountName))
      .toEqual(['Cross Margin', 'Isolated Margin', 'DeFi Flexible', 'DeFi Locked']);
    expect(['Earning Fixed 4.5%', 'Futures USD-M', 'Unified Trading', 'Margin Staked SOL', 'binance'].map(accountName))
      .toEqual(['Earning Fixed 4.5%', 'Futures USD-M', 'Unified Trading', 'Margin Staked SOL', 'binance']);
  });
});

describe('the group of a balance typed in', () => {
  const typed = (group?: string) => Object.assign(new AssetDTO('t1', 'USDT', '5', 'USDT Earn', 2, AssetType.crypto), group ? { group } : {});
  const on = new Map([['binance', assetSource(new AssetDTO('binance_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, true))]]);
  it('is the source it was put in while that source is on, else Cash / Manual (the group kept for when it is on again)', () => {
    expect(assetSource(typed('binance'), on)).toMatchObject({ key: 'binance', label: 'Binance' });
    expect(assetSource(typed('okx'), on)).toMatchObject({ key: 'manual', label: 'Cash / Manual' });
    expect(assetSource(typed('binance'))).toMatchObject({ key: 'manual' });
    expect(assetSource(typed())).toMatchObject({ key: 'manual' });
  });
  it('is a group of the user\'s own, by its name, marked with its first character', () => {
    expect(assetSource(typed('own:Pension fund'))).toMatchObject({ key: 'own:Pension fund', label: 'Pension fund', mark: 'P', icon: null });
    expect(assetSource(typed('own:🏠 Home')).mark).toBe('🏠');
    expect(assetSource(typed('own:Home')).tint).toBe(assetSource(typed('own:home')).tint);
    // ('own:' and nothing: none)
    expect(assetSource(typed('own:'))).toMatchObject({ key: 'manual' });
  });
  it('leaves it typed in (editable) and in Cash / Manual in the history, wherever it is listed', () => {
    expect(isManual(typed('binance'))).toBe(true);
    expect(historySource(typed('binance'))).toBe('manual');
    expect(historySource(typed('own:Safe'))).toBe('manual');
  });
  it('is Cash / Manual for a group that isn\'t text (stored data, a backup, may hold anything)', () => {
    for (const group of [5, null, {}, ['own:Safe'], true]) {
      const a = Object.assign(new AssetDTO('t1', 'USDT', '5', 'USDT Earn', 2, AssetType.crypto), { group });
      expect(assetSource(a, new Map()).key).toBe('manual');
    }
    expect(isOwnGroup(5)).toBe(false);
  });
  it('is no group for a synced balance', () => {
    const synced = Object.assign(new AssetDTO('binance_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, true), { group: 'own:Safe' });
    expect(assetSource(synced).key).toBe('binance');
  });
});

describe('a balance counted under a wallet in the browser other than MetaMask', () => {
  const A = '0x00000000000000000000000000000000000000ab';
  const held = Object.assign(new AssetDTO(`metamask ETH Base ${A}`, 'ETH', '1', `ETH Base ${A}`, 8, AssetType.crypto),
    { address: A, addressName: 'Main', wallet: RABBY });
  it('is that wallet\'s on the dashboard, called and marked by its name', () => {
    expect(assetSource(held)).toMatchObject({ key: 'wallet:io.rabby', label: 'Rabby', mark: 'R', icon: null });
    expect(holdingTitle(held, 'ETH', 'Ether')).toBe('Ether · Rabby');
    expect(nameWithAddress(held, true)).toBe('ETH Base Main'); // (which of the wallet's addresses it is on)
    expect(isManual(held)).toBe(false);
  });
  it('is its address\'s in the history, as MetaMask\'s are: nothing there depends on the wallet', () => {
    expect(historySource(held)).toBe(`address:${A}`);
  });
});
