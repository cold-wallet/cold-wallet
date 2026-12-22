import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { AccountInfo, SpotAccount } from '../integrations/binance/binanceApiClient';
import { assetRefreshScope, refreshMinGap, scopeLabel, sourceLabelOf } from './scopes';
import { chainScope } from './scopeKeys';
import { assetView, balancesComing, headerView, sourceView } from './describe';
import { begin, fail, succeed } from './refreshState';
import { binanceFailKind } from '../integrations/binance/binanceErrors';
import { okxFailKind } from '../integrations/okx/useOkxLoader';
import { monobankFailKind } from '../integrations/monobank/useMonobankLoader';
import { ccxtFailKind } from '../integrations/ccxt/useCcxtLoader';
import { withOkxSpotCurrency, OkxAccount } from '../integrations/okx/okxApiClient';

const binance = (id: string, currency: string) =>
  new AssetDTO(id, currency, '1', currency, 8, AssetType.crypto, true);
const okx = (id: string, currency: string) =>
  new AssetDTO(id, currency, '2', currency, 8, AssetType.crypto, false, false, true);
const metamask = (id: string) =>
  new AssetDTO(id, 'USDC', '3', 'USDC', 6, AssetType.crypto, false, false, false, false, null, true);
const monobank = new AssetDTO('monobank_1', 'UAH', '100', 'UAH', 2, AssetType.fiat, false, true);
const kraken = new AssetDTO('kraken_BTC SPOT', 'BTC', '1', 'BTC SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken');

describe('which part a holding refresh loads', () => {
  const info = new AccountInfo(
    { accountType: 'SPOT', balances: [binance('binance_SPOT_BTC', 'BTC')] } as unknown as SpotAccount,
    [], [], [], [], [binance('binance_funding_USDT', 'USDT')],
  );
  info.savingsFlexible = [binance('binance_simple_earn_flexible_ETH', 'ETH')];

  it('a Tron or TON address\'s: the address, all its holdings read at once', () => {
    const t = Object.assign(new AssetDTO('chain USDT Tron TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 'USDT', '1', 'USDT Tron TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 6, AssetType.crypto),
      { address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' });
    expect(assetRefreshScope(t, null, () => false)).toBe(chainScope('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'));
  });

  it('Binance: the section the holding came from', () => {
    expect(assetRefreshScope(binance('binance_SPOT_BTC', 'BTC'), info)).toBe('binance/spot');
    expect(assetRefreshScope(binance('binance_funding_USDT', 'USDT'), info)).toBe('binance/funding');
    expect(assetRefreshScope(binance('binance_simple_earn_flexible_ETH', 'ETH'), info)).toBe('binance/savingsFlexible');
    expect(assetRefreshScope(binance('binance_gone_X', 'X'), info)).toBeNull();
  });

  it('OKX: one coin of the trading account, or the whole sub-account', () => {
    expect(assetRefreshScope(okx('okx_spot_BTC', 'BTC'), null)).toBe('okx/spot/BTC');
    expect(assetRefreshScope(okx('okx_sub_ETH', 'ETH'), null)).toBe('okx/sub');
    // (the funding account and earn load whole)
    expect(assetRefreshScope(okx('okx_funding_USDT', 'USDT'), null)).toBe('okx/funding');
    expect(assetRefreshScope(okx('okx_earn_USDT', 'USDT'), null)).toBe('okx/earn');
    expect(assetRefreshScope(okx('okx_onchain_DOT', 'DOT'), null)).toBe('okx/onchain');
  });

  it('MetaMask: the token itself; Monobank and ccxt exchanges: none (they load everything at once)', () => {
    expect(assetRefreshScope(metamask('metamask USDC base 0xabc'), null)).toBe('metamask/metamask USDC base 0xabc');
    // a token found under an older coin list (renamed since, or a bridged copy no longer listed)
    expect(assetRefreshScope(metamask('metamask MATIC polygon 0xabc'), null, () => false)).toBeNull();
    expect(assetRefreshScope(monobank, null)).toBeNull();
    expect(assetRefreshScope(kraken, null)).toBeNull();
  });

  it('an address of its own (not counted under MetaMask): the token, under the address\'s source', () => {
    const own = Object.assign(new AssetDTO('metamask USDC base 0xabc', 'USDC', '3', 'USDC', 6, AssetType.crypto), { address: '0xabc' });
    expect(assetRefreshScope(own, null)).toBe('address:0xabc/metamask USDC base 0xabc');
    expect(assetRefreshScope(own, null, () => false)).toBeNull();
    // counted under MetaMask, the same: its refresh state never moves
    own.isMetaMaskAsset = true;
    expect(assetRefreshScope(own, null)).toBe('address:0xabc/metamask USDC base 0xabc');
  });
});

describe('names and limits', () => {
  it('names scopes the way the dashboard does', () => {
    expect(scopeLabel('binance/futuresUsdM')).toBe('USDⓈ-M futures');
    expect(scopeLabel('okx/sub')).toBe('Sub-account');
    expect(['okx/funding', 'okx/earn', 'okx/onchain'].map(scopeLabel)).toEqual(['Funding account', 'Simple Earn', 'On-chain earn']);
    // an exchange's account, as it calls it
    expect(['ccxt:blofin/usdc futures', 'ccxt:blofin/copy trading', 'ccxt:bybit/funding', 'ccxt:kraken/other'].map(scopeLabel))
      .toEqual(['USDC Futures account', 'Copy Trading account', 'Funding account', 'Other account']);
    expect(scopeLabel('okx/spot/BTC')).toBe('BTC');
    expect(scopeLabel('metamask/metamask USDC base 0xabc')).toBe('USDC on base');
    expect(scopeLabel('metamask/metamask USDC BNB Smart Chain 0xabc')).toBe('USDC on BNB Smart Chain');
    expect(sourceLabelOf('ccxt:kraken')).toBe('Kraken');
    // an address of its own: its tokens as MetaMask's are, the address shortened
    const own = 'address:0x00000000000000000000000000000000000000ab/metamask USDC Base 0x00000000000000000000000000000000000000ab';
    expect(scopeLabel(own)).toBe('USDC on Base');
    expect(sourceLabelOf(own)).toBe('0x0000…00ab');
    expect(sourceLabelOf('address:0x00000000000000000000000000000000000000ab')).toBe('0x0000…00ab');
    expect(sourceLabelOf('metamask/metamask USDC base 0xabc')).toBe('MetaMask');
    // a Tron or TON address's: all its holdings at once, the address as it is written
    const tron = chainScope('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
    expect(tron).toBe('address:tr7nhqjekqxgtci8q8zy4pl8otszgjlj6t/chain TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
    expect(scopeLabel(tron)).toBe('Tron balances');
    expect(sourceLabelOf(tron)).toBe('TR7NHq…Lj6t');
    expect(scopeLabel(chainScope('UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p'))).toBe('TON balances');
    expect(scopeLabel(chainScope('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'))).toBe('Bitcoin balances');
    // (a wallet's key that may be either's is read on both)
    expect(scopeLabel(chainScope('zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs')))
      .toBe('Bitcoin and Litecoin balances');
    expect(sourceLabelOf('prices/okx')).toBe('Prices');
  });

  it('Monobank and Binance staking/Earn are limited to one request a minute; the rest are not', () => {
    expect(refreshMinGap('monobank')).toBe(60_000);
    expect(refreshMinGap('prices/monobank')).toBe(60_000);
    expect(refreshMinGap('binance/savingsFlexible')).toBe(60_000);
    expect(refreshMinGap('binance/spot')).toBe(0);
    expect(refreshMinGap('ccxt:kraken')).toBe(0);
  });
});

describe('when a failure is retried', () => {
  it('Binance: throttling is retried; an error on spot means the keys, on another section that it is not offered', () => {
    expect(binanceFailKind('spot', new TypeError('Failed to fetch'))).toBe('retry');
    expect(binanceFailKind('spot', Object.assign(new Error('Invalid API-key'), { code: -2015 }))).toBe('fatal');
    expect(binanceFailKind('futuresUsdM', Object.assign(new Error('Invalid API-key'), { code: -2015 }))).toBe('unavailable');
    expect(binanceFailKind('funding', Object.assign(new Error('Too many requests'), { code: -1003 }))).toBe('retry');
  });

  it('OKX: network errors and rate limits are retried, API errors are not', () => {
    expect(okxFailKind('okx/spot', { code: 'ERR_NETWORK', message: 'Network Error' })).toBe('retry');
    expect(okxFailKind('okx/spot', { code: '50011', msg: 'Rate limit reached' })).toBe('retry');
    expect(okxFailKind('okx/spot', { code: '50111', msg: 'Invalid OK-ACCESS-KEY' })).toBe('fatal');
    expect(okxFailKind('okx/sub', { code: '58117', msg: 'Sub-account does not exist' })).toBe('unavailable');
  });

  it('Monobank: a rejected token is not retried; a rate limit or network error is', () => {
    expect(monobankFailKind(403)).toBe('fatal');
    expect(monobankFailKind(429)).toBe('retry');
    expect(monobankFailKind(undefined)).toBe('retry');
  });

  it('ccxt: rejected keys and unknown exchanges are not retried', () => {
    expect(ccxtFailKind(401)).toBe('fatal');
    expect(ccxtFailKind(404)).toBe('fatal');
    expect(ccxtFailKind(0)).toBe('retry');
    expect([-7, -8, -9].map(ccxtFailKind)).toEqual(['retry', 'retry', 'retry']);
  });
});

describe('OKX single-coin refresh', () => {
  it('replaces only that coin, and drops it when none is left', () => {
    const account = new OkxAccount([okx('okx_spot_BTC', 'BTC'), okx('okx_spot_ETH', 'ETH')], [okx('okx_sub_BTC', 'BTC')]);
    const updated = withOkxSpotCurrency(account, 'BTC', [okx('okx_spot_BTC', 'BTC')]);
    expect(updated.spotAccountBalances?.map((a) => a.currency).sort()).toEqual(['BTC', 'ETH']);
    expect(updated.subAccountBalances).toHaveLength(1);
    const sold = withOkxSpotCurrency(account, 'BTC', []);
    expect(sold.spotAccountBalances?.map((a) => a.currency)).toEqual(['ETH']);
  });
});

describe('what the buttons show', () => {
  const T = 1_000_000;

  it('Monobank waits out its minute after a manual refresh, with a countdown', () => {
    const s = succeed(begin({}, ['monobank'], T, true), 'monobank', T + 500);
    const v = sourceView(s, 'monobank', T + 18_000);
    expect(v.blockedUntil).toBe(T + 60_000);
    expect(v.title).toMatch(/available in 42 s/);
    expect(sourceView(s, 'monobank', T + 60_000).blockedUntil).toBe(0);
  });

  it('MetaMask\'s shows the addresses it gives here, each under its own; an address\'s own, its own', () => {
    const a = 'address:0xa/metamask ETH Ethereum 0xa';
    const b = 'address:0xb/metamask ETH Ethereum 0xb';
    const s = fail(begin(begin({}, [a], T, false), [b], T, true), b, T + 100, 'timeout', 'retry');
    expect(sourceView(s, 'metamask', T + 200, ['address:0xa']).spinning).toBe(true);
    expect(sourceView(s, 'metamask', T + 200, ['address:0xa']).tone).toBe('idle');
    expect(sourceView(s, 'address:0xb', T + 200).tone).toBe('warn');
    expect(sourceView(s, 'address:0xb', T + 200).title).toMatch(/^Refresh 0xb/);
    // called as the dashboard calls it: by its name
    expect(sourceView(s, 'address:0xb', T + 200, undefined, 'Main').title).toMatch(/^Refresh Main\n/);
    // MetaMask locked: none of them is its
    expect(sourceView(s, 'metamask', T + 200, []).spinning).toBe(false);
  });

  it('Binance never waits as a whole: its core sections can always load', () => {
    let s = succeed(begin({}, ['binance/spot', 'binance/savingsFlexible'], T, true), 'binance/spot', T);
    s = succeed(s, 'binance/savingsFlexible', T);
    expect(sourceView(s, 'binance', T + 5_000).blockedUntil).toBe(0);
    // but a Simple Earn holding's own button does
    const earn = binance('binance_simple_earn_flexible_ETH', 'ETH');
    expect(earn.isBinanceAsset).toBe(true);
    expect(assetView(s, 'binance/savingsFlexible', T + 5_000).blockedUntil).toBe(T + 60_000);
  });

  it('the header spins for the first price load and for clicks, not for the quiet price polls', () => {
    let s = begin({}, ['prices/binance'], T, false);
    expect(headerView(s, T).spinning).toBe(true);              // first load: nothing loaded yet
    s = succeed(s, 'prices/binance', T + 300);
    s = begin(s, ['prices/binance'], T + 15_000, false);
    expect(headerView(s, T + 15_100).spinning).toBe(false);    // a poll every 15 s: quiet
    s = begin(s, ['prices/binance'], T + 15_200, true);
    expect(headerView(s, T + 15_300).spinning).toBe(true);     // a click: the user is waiting
    s = succeed(succeed(s, 'prices/binance', T + 15_500), 'prices/binance', T + 15_600);
    expect(headerView(s, T + 15_700).spinning).toBe(false);
  });

  it('the header doesn\'t spin for prices tried again after they failed: Binance where it turns the device away', () => {
    let s = begin({}, ['prices/binance'], T, false);
    expect(headerView(s, T).spinning).toBe(true);              // its first try: the dashboard waits for it
    s = fail(s, 'prices/binance', T + 100, 'Network Error', 'retry');
    s = begin(s, ['prices/binance'], T + 15_100, false);
    expect(headerView(s, T + 15_200).spinning).toBe(false);    // its retry, every minute by now: quiet
    s = begin(s, ['prices/binance'], T + 15_300, true);
    expect(headerView(s, T + 15_400).spinning).toBe(true);     // a click: the user is waiting
  });

  it('balances are coming while a source is on its first try, not while one that has loaded loads again', () => {
    let s = begin({}, ['binance/spot', 'prices/binance'], T, false);
    expect(balancesComing(s)).toBe(true);                      // first load
    s = succeed(s, 'binance/spot', T + 300);
    expect(balancesComing(s)).toBe(false);                     // (prices aren't balances)
    s = begin(s, ['binance/spot'], T + 60_000, false);
    expect(headerView(s, T + 60_100).spinning).toBe(true);
    expect(balancesComing(s)).toBe(false);                     // the poll every minute: its balances stay
    // one that hasn't loaded and has failed may keep failing: not waited for, waiting to try again or trying
    s = fail(begin(s, ['metamask/x'], T, false), 'metamask/x', T + 100, 'timeout', 'retry');
    expect(balancesComing(s)).toBe(false);
    s = begin(s, ['metamask/x'], T + 15_100, false);
    expect(balancesComing(s)).toBe(false);
    // a Monobank jar it can't read, retried quietly for as long as it stays so (the header stands still)
    const jar = fail(begin({}, ['monobank/jar'], T, false), 'monobank/jar', T, 'Jar is being updated', 'retry', true);
    expect(headerView(jar, T + 100).spinning).toBe(false);
    expect(balancesComing(jar)).toBe(false);
  });

  it('failed prices leave the header alone; a connected source failing colours it', () => {
    let s = fail(begin({}, ['prices/coingecko'], T, false), 'prices/coingecko', T + 100, '429', 'retry');
    expect(headerView(s, T + 200)).toMatchObject({ spinning: false, tone: 'idle' });
    expect(headerView(s, T + 200).title).not.toMatch(/CoinGecko/);

    s = fail(begin(s, ['binance/funding'], T, false), 'binance/funding', T + 300, 'timeout', 'retry');
    expect(headerView(s, T + 400)).toMatchObject({ spinning: true, tone: 'warn' });
    expect(headerView(s, T + 400).title).toMatch(/Binance · Funding failed: timeout · retrying in 15 s/);

    s = fail(begin(s, ['okx/spot'], T, false), 'okx/spot', T + 500, 'Invalid OK-ACCESS-KEY', 'fatal');
    expect(headerView(s, T + 600).tone).toBe('error');

    // a part not offered for the account is noted on its source, not in the header
    s = fail(begin(s, ['binance/futuresCoinM'], T, false), 'binance/futuresCoinM', T + 700, 'No permission', 'unavailable');
    expect(headerView(s, T + 800).title).not.toMatch(/Not available/);
    expect(sourceView(s, 'binance', T + 800).title).toMatch(/Not available: COIN-M futures/);
  });

  it('calls a source what the dashboard does, and says once what many of its tokens failed of', () => {
    const scope = (n: number) => `address:0xa/metamask T${n} Polygon 0xa`;
    const failed = (quiet: boolean) => [1, 2, 3, 4].reduce((s, n) =>
      fail(begin(s, [scope(n)], T, false), scope(n), T + n * 1_000, 'The network did not answer', 'retry', quiet), {});
    const named = () => 'MetaMask';
    // (quiet: no token is named, so one line, with the first retry)
    expect(headerView(failed(true), T + 4_000, named).title.split('\n').slice(1))
      .toEqual(['MetaMask: The network did not answer · retrying in 12 s']);
    expect(sourceView(failed(true), 'address:0xa', T + 4_000).title.split('\n').slice(1))
      .toEqual(['The network did not answer · retrying in 12 s']);
    // (after a click each is named)
    expect(headerView(failed(false), T + 4_000, named).title.split('\n').slice(1)).toEqual([4, 3, 2].map((n) =>
      expect.stringContaining(`MetaMask · T${n} on Polygon failed: The network did not answer`)));
  });

  it('failed Monobank exchange rates say when they are retried: after two quick retries, in 5 minutes', () => {
    let s = {};
    [0, 60_000, 120_000].forEach((at) => {
      s = fail(begin(s, ['prices/monobank'], T + at, false), 'prices/monobank', T + at + 100, '429', 'retry');
    });
    expect(sourceView(s, 'prices', T + 120_100).title).toMatch(/Monobank exchange rates failed: 429 · retrying in 300 s/);
  });

  it('"updated" says when the source last loaded, and which part lags behind', () => {
    let s = succeed(begin({}, ['binance/spot', 'binance/savingsFixed'], T, false), 'binance/savingsFixed', T);
    s = succeed(s, 'binance/spot', T + 4 * 60_000);
    expect(sourceView(s, 'binance', T + 4 * 60_000 + 2_000).title)
      .toMatch(/Updated just now · Locked Simple Earn 4 min ago/);
  });

  it('a holding spins while its section loads and says when it last loaded', () => {
    let s = begin({}, ['okx/spot'], T, false);
    expect(assetView(s, 'okx/spot/BTC', T).spinning).toBe(true);
    s = succeed(s, 'okx/spot', T + 1_000);
    const v = assetView(s, 'okx/spot/BTC', T + 3 * 60_000);
    expect(v.spinning).toBe(false);
    expect(v.title).toMatch(/Updated 3 min ago/);
  });
});

describe('a failure whose reason is known', () => {
  const T = 1_000_000;

  it('is said in words of ours; one there is nothing to put right about is not coloured, and nothing spins for it', () => {
    const closed = fail({}, 'ccxt:kraken', T, 'kraken GET https://… fetch failed', 'fatal', true, 'closed');
    const head = headerView(closed, T);
    expect([head.tone, head.spinning]).toEqual(['idle', false]);
    expect(head.title.split('\n')).toEqual(['Refresh all', 'Kraken doesn’t seem to allow connecting from a browser.']);
    // a part that isn't offered is left out there, unless something is to be put right
    const sub = (why?: 'no-sub') => headerView(fail({}, 'okx/sub', T, 'x', 'unavailable', false, why), T);
    expect(sub().title).not.toContain('ub-account');
    expect([sub('no-sub').title.includes('Check its name'), sub('no-sub').tone]).toEqual([true, 'idle']);
    expect(headerView(fail({}, 'binance/spot', T, 'Invalid API-key', 'fatal'), T).tone).toBe('error');
    const main = headerView(fail({}, 'ccxt:whitebit/main', T, 'x', 'unavailable', false, 'no-account'), T);
    expect(main.title).toContain('WhiteBIT didn’t give the balances of its Main account.');
    expect(sourceView(fail({}, 'ccxt:whitebit/main', T, 'No answer', 'retry'), 'ccxt:whitebit', T).title).toContain('Main account failed: No answer');
  });

  it('is said once for all the parts it stopped, with the first retry', () => {
    const at = (key: string, when: number, s = {}) => fail(s, key, when, '-1021', 'retry', false, 'clock');
    const s = at('binance/spot', T, at('binance/funding', T - 5_000, at('binance/marginCross', T)));
    const lines = headerView(s, T).title.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^Binance turned down the time of this device\. Check its clock\. · retrying in 10 s$/);
    // (where it isn't known, each part says its own)
    const own = fail(fail({}, 'binance/spot', T, 'down', 'retry'), 'binance/funding', T, 'down', 'retry');
    expect(headerView(own, T).title.split('\n')).toHaveLength(3);
  });
});
