// ui/visual.ts — bridges the real AssetDTO to the new design's visual needs
// (source chip metadata + deterministic per-currency color/glyph). Presentational only.
import AssetDTO, { isAddressAsset, METAMASK_WALLET, walletOf, type BrowserWallet } from '../domain/AssetDTO';
import { kindOf, typeOf, type AssetKind } from '../domain/currencyKind';
import { ADDRESS_SOURCE, addressSourceKey, isAddressSource, METAMASK } from '../refresh/scopeKeys';
import { networkOf, sourceBadgeUrl, sourceIconUrl } from './assetIcons';
import fiatCurrencies from '../fiatCurrencies';
import { exchangeTitle } from '../integrations/ccxt/exchangeNames';

export interface SourceMeta {
  key: string;
  label: string;
  mark: string;
  tint: string;
  /** bundled brand icon URL, or null to show the tinted `mark` letter */
  icon: string | null;
  /** the smaller mark for the badge on each holding (falls back to `icon`) */
  badge?: string | null;
}

const SOURCE_LABELS: Record<string, string> = { binance: 'Binance', okx: 'OKX', monobank: 'Monobank', metamask: METAMASK_WALLET.name, manual: 'Cash / Manual' };
/** A source's name by its key, as assetSource gives it ('ccxt:binanceus' → "Binance.US"): also for one no holding
 *  comes from now. */
export const sourceLabel = (key: string): string => SOURCE_LABELS[key]
  ?? (key.startsWith('ccxt:') ? exchangeTitle(key.slice(5))
    : isAddressSource(key) ? shortAddress(key.slice(ADDRESS_SOURCE.length)) : key);

/** An address as a source is called when it has no name: "0x1234…abcd". */
export const shortAddress = (address: string): string => {
  // (a wallet's key with its descriptor, "wpkh(xpub…)": the key)
  const bare = address.includes('(') ? address.replace(/^[a-z(]+\(|\)+$/g, '') : address;
  return bare.length > 14 ? bare.slice(0, 6) + '…' + bare.slice(-4) : bare;
};

/** the mark of an address's own source */
export const ADDRESS_MARK = { mark: '◇', tint: '#7d8fb3' };

export const METAMASK_SOURCE: SourceMeta = { key: 'metamask', label: SOURCE_LABELS.metamask, mark: 'M', tint: '#e2761b', icon: sourceIconUrl('metamask') };

/** Where the balances typed in are, those not put in another group. */
export const MANUAL_SOURCE: SourceMeta = { key: 'manual', label: SOURCE_LABELS.manual, mark: '$', tint: '#8a94a6', icon: null };

/** An integration as a source, by its name: Binance, OKX, Monobank, or a ccxt exchange by its id. */
export function integrationSource(name: string): SourceMeta {
  if (name === 'binance') return { key: 'binance', label: SOURCE_LABELS.binance, mark: 'B', tint: '#e0a82e', icon: sourceIconUrl('binance') };
  if (name === 'okx') return { key: 'okx', label: SOURCE_LABELS.okx, mark: 'X', tint: '#c9ccd1', icon: sourceIconUrl('okx') };
  if (name === 'monobank') return { key: 'monobank', label: SOURCE_LABELS.monobank, mark: 'm', tint: '#b6bcc6', icon: sourceIconUrl('monobank'), badge: sourceBadgeUrl('monobank') };
  // (called by its name, "Binance.US"; known by its id, "binanceus", as its icon is)
  return { key: 'ccxt:' + name, label: exchangeTitle(name), mark: (name[0] || 'C').toUpperCase(), tint: '#9aa7b8', icon: sourceIconUrl(name) };
}

/** An address as a source: called by its name, or by itself. */
export const addressSource = (address: string, name?: string): SourceMeta =>
  ({ key: addressSourceKey(address), label: name || shortAddress(address), ...ADDRESS_MARK, icon: null });

/** A group of the user's own (see AssetDTO.group): its key starts so. */
export const OWN_GROUP = 'own:';
export const isOwnGroup = (key: unknown): key is string => typeof key === 'string' && key.startsWith(OWN_GROUP) && key.length > OWN_GROUP.length;

/** A name's first character as it is seen (an emoji with its joiners, a letter with its accent), in capitals. */
export function firstMark(name: string): string {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  const first = Seg ? new Seg(undefined, { granularity: 'grapheme' }).segment(name)[Symbol.iterator]().next().value?.segment : Array.from(name)[0];
  return (first ?? '').toUpperCase();
}

/** A group of the user's own as a source: its name's first character on a color of its name's (the same for
 *  "Pension" and "pension", which are one group). */
export function ownGroupSource(key: string): SourceMeta {
  const name = key.slice(OWN_GROUP.length);
  return { key, label: name, mark: firstMark(name), tint: assetColor(name.toLowerCase()), icon: null };
}

/** A wallet in the browser as a source: MetaMask, or another by its name and the icon it announces itself with (none, or
 *  where it isn't in this browser: its first letter). */
export const walletSource = (w: BrowserWallet): SourceMeta => w.key === METAMASK ? METAMASK_SOURCE
  : { key: w.key, label: w.name, mark: firstMark(w.name), tint: assetColor(w.name.toLowerCase()), icon: w.icon ?? null };

/** Which funding source a holding came from (derived from the AssetDTO origin flags). A balance typed in is in
 *  the group it was put in: one of the user's own, or a source among `sources` (those on now, see groupSources);
 *  otherwise, in Cash / Manual. */
export function assetSource(a: AssetDTO, sources?: ReadonlyMap<string, SourceMeta>): SourceMeta {
  if (a.isBinanceAsset) return integrationSource('binance');
  if (a.isOkxAsset) return integrationSource('okx');
  if (a.isMonobankAsset) return integrationSource('monobank');
  const wallet = walletOf(a);
  if (wallet) return walletSource(wallet);
  // an address of its own (not counted under a wallet in the browser): a source of its own, called by its name
  if (a.address) return addressSource(a.address, a.addressName);
  if (a.isCcxtAsset) {
    return a.ccxtExchangeName ? integrationSource(a.ccxtExchangeName) : { key: 'ccxt:CCXT', label: 'CCXT', mark: 'C', tint: '#9aa7b8', icon: sourceIconUrl('CCXT') };
  }
  // (stored data, a backup, may hold anything there: what isn't a key is no group)
  const group = typeof a.group === 'string' ? a.group : undefined;
  if (isOwnGroup(group)) return ownGroupSource(group);
  return (group && sources?.get(group)) || MANUAL_SOURCE;
}

/** The source a holding is in in the history: an address's balances are the address's own, those of a wallet in
 *  the browser too, so that it switched off, locked or not on the device changes nothing there (see pointSources);
 *  one typed in, Cash / Manual's, whatever group it is listed in (were it Binance's, Binance not loading would
 *  leave it out of a point); the rest, as on the dashboard. */
export function historySource(a: AssetDTO): string {
  return a.address ? addressSourceKey(a.address) : isManual(a) ? MANUAL_SOURCE.key : assetSource(a).key;
}

/** True for hand-entered holdings (editable/deletable); integration assets are synced/locked. */
export function isManual(a: AssetDTO): boolean {
  return !a.isBinanceAsset && !a.isOkxAsset && !a.isMonobankAsset && !isAddressAsset(a) && !a.isCcxtAsset;
}

/** Deterministic chip color from a currency code (stable across renders). */
export function assetColor(code: string): string {
  let h = 0;
  for (let i = 0; i < code.length; i++) h = (h * 31 + code.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  const sat = 50 + (h % 20);
  return `hsl(${hue}deg ${sat}% 62%)`;
}

/** said of a worth counted at such a price (see PriceService.isApproximate) */
export const APPROXIMATE = 'Approximate price: on the stock exchange it may be different';

/** Short glyph shown inside the coin chip (currency ticker, trimmed). Tickers of up to 4 visible
 *  characters are kept verbatim, punctuation included, so "USD+" never reads as "USD". Longer
 *  ones are cut to 3, built from their letters and digits when they have any: "1-COIN-CAN-…" →
 *  "1CO", "DOG•GO•…" → "DOG", no stray combining marks ("( ͡° ͜ʖ ͡°)"). Counts characters, not
 *  UTF-16 units, so emoji / astral tickers are never cut in half. */
export function assetSym(code: string): string {
  const visible = Array.from(code.toUpperCase()).filter((c) => !/[\p{M}\s]/u.test(c));
  if (visible.length <= 4) return visible.join('');
  const alnum = visible.filter((c) => /[\p{L}\p{N}]/u.test(c));
  const chars = alnum.length ? alnum : visible;
  return chars.length <= 4 ? chars.join('') : chars.slice(0, 3).join('');
}

// Wide glyphs (CJK, Hangul, full-width forms, emoji) take ~1.6× a Latin capital's width;
// combining marks (the ͡ in "( ͡° ͜ʖ ͡°)") take none.
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u;
const COMBINING = /\p{M}/u;

/** Visual width of a chip label in "Latin capital" units, for picking its font-size step. */
export function glyphWidth(label: string): number {
  let w = 0;
  for (const ch of Array.from(label)) w += COMBINING.test(ch) ? 0 : WIDE.test(ch) ? 1.6 : 1;
  return w;
}

/** Middle-truncate long 0x… hex addresses inside a label so they don't overflow the row. */
export function shortenAddresses(text: string): string {
  return text.replace(/0x[0-9a-fA-F]{12,}/g, (m) => m.slice(0, 8) + '…' + m.slice(-6));
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Where `word` stands in `text` as a word of its own (not inside a longer one), ignoring case;
 *  -1 when it doesn't. "USD" is a word of "Cash USD" and of "USD-M", not of "USDT". */
export function wordIndexOf(text: string, word: string): number {
  if (!word) return -1;
  const t = text.toLowerCase(), w = word.toLowerCase();
  for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) {
    const before = text[i - 1], after = text[i + w.length];
    if (!(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after))) return i;
  }
  return -1;
}

/** A holding's name with its currency in it once: as it is when the currency is already a word of
 *  it ("USDT Ethereum 0x…", "Cash USD"), otherwise after the currency ("BTC Spot · Bitcoin"). Long
 *  addresses in it are shortened, as in the list. For a treemap's tile, whose amount has no code beside it. */
export function holdingName(name: string, code: string): string {
  return shortenAddresses(wordIndexOf(name, code) >= 0 ? name : `${code} ${name}`);
}

/** Tickers longer than this may be cut short in the row's amount (`.amt-code` holds about 12 of its
 *  monospace characters, and gives way first on a narrow phone), so the row's name keeps them. */
const LONG_CODE = 10;
export const isLongCode = (code: string) => Array.from(code).length > LONG_CODE;
/** What joins the currency to the rest of a name: spaces, and a separator right after the code
 *  ("BTC-cold", "BTC: cold") or standing on its own ("USDT - savings"). A mark that starts the
 *  user's own text (".NET course", "/repairs") stays. */
const AFTER_CODE = /^(?:[-–—·:|/,](?!\s)|\s*[-–—·:|/,](?:\s+|$))?\s*/u;

/** A holding's name with the address it is on called as the user calls it ("ETH Base 0x…" → "ETH Base Main").
 *  `grouped`: shown under, or beside, the source's own name, which says it already ("ETH Base"). */
export function nameWithAddress(a: Pick<AssetDTO, 'name' | 'address' | 'addressName' | 'wallet'> & { isMetaMaskAsset?: boolean }, grouped = false): string {
  const { address, addressName } = a;
  const at = address ? a.name.toLowerCase().indexOf(address.toLowerCase()) : -1;
  if (!address || at < 0) return a.name;
  const called = grouped && !walletOf(a) ? ''
    : addressName && addressName !== shortAddress(address) ? addressName : a.name.slice(at, at + address.length);
  return (a.name.slice(0, at) + called + a.name.slice(at + address.length)).trim();
}

/** A holding as the charts' legends call it: as its row in the list does (see holdingRowName), with its source,
 *  which the list says in the group's header ("Spot · Bitcoin · Binance", "Ether · Main", "cold · Cash / Manual").
 *  `fullName`: its coin's or currency's full name. */
export const holdingTitle = (a: AssetDTO, code = a.currency, fullName?: string): string =>
  `${holdingRowName(a, code, fullName)} · ${assetSource(a).label}`;

/** The same for one that isn't held any more, by what the history recorded of it; its address called as it is
 *  now (`names`), and under the wallet in the browser it is in now (`wallets`, by the address's source). */
export function pastHoldingTitle(id: string, was: { name: string; currency: string; source: string; kind?: AssetKind },
                                 names: ReadonlyMap<string, string | undefined>, wallets: ReadonlyMap<string, BrowserWallet>,
                                 fullName?: string): string {
  // (the id of one read from an address ends with it, see useMetaMaskLoader and useChainAddressLoader: a Tron one
  // as it is written)
  const read = /^metamask .* (0x[0-9a-f]{40})$/i.exec(id)?.[1].toLowerCase() ?? /^chain .* (\S+)$/.exec(id)?.[1];
  const address = read && [...names.keys()].find((k) => k.toLowerCase() === read.toLowerCase()) || read;
  if (!address) {
    // (what its row was: an exchange's is named by its account, see holdingRowName)
    const { name, currency, source, kind = 'crypto' } = was;
    const a = { name, currency, type: typeOf(kind), isBinanceAsset: source === 'binance', isOkxAsset: source === 'okx', isCcxtAsset: source.startsWith('ccxt:') };
    return `${holdingRowName(a as AssetDTO, currency, fullName)} · ${sourceLabel(source)}`;
  }
  const addressName = names.get(address);
  return `${fullName?.trim() || was.currency} · ` + (wallets.get(addressSourceKey(address))?.name || addressName || shortAddress(address));
}

/** The name a holding's row shows: its name without the currency every source puts in front
 *  ("UAH fop" → "fop", "USDC Base 0x…" → "Base 0x…"), since the amount beside it carries the
 *  currency already. A name that says nothing past the currency ("BTC", the default "BTC amount")
 *  gives way to the coin's full name ("Bitcoin"), or the code when that isn't known. Display only:
 *  the holding keeps its name for search, backup and the row's tooltip. */
export function rowName(name: string, code: string, fullName?: string): string {
  const rest = nameRest(name, code);
  return rest ? shortenAddresses(rest) : fullName?.trim() || code;
}

/** What a name says past the currency in front of it ("BTC Spot" → "Spot"); empty where it says nothing more
 *  ("BTC", "BTC amount"). A long ticker stays in it (`keepLong`): the amount beside it shows only its start
 *  (`.amt-code`). */
function nameRest(name: string, code: string, keepLong = true): string {
  const rest = wordIndexOf(name, code) === 0 && !(keepLong && isLongCode(code))
    ? name.slice(code.length).replace(AFTER_CODE, '').trim()
    : name.trim();
  return rest.toLowerCase() === 'amount' ? '' : rest;
}

/** An exchange's account as its rows call it. Its name as the integration gives it, without what the group's
 *  header says already ("SPOT binance", "funding OKX"), in one case ("Spot", "Funding"), and some of Binance's
 *  in the words other exchanges use ("Margin Cross" → "Cross Margin"). One not known here stays as it is
 *  (Bybit's come from its API). */
const ACCOUNT_NAMES: { readonly [name: string]: string } = {
  spot: 'Spot', funding: 'Funding', earn: 'Earn', 'on-chain earn': 'On-chain Earn', sub: 'Sub-account',
  'margin cross': 'Cross Margin', 'margin isolated': 'Isolated Margin',
  'staking flexible defi': 'DeFi Flexible', 'staking locked defi': 'DeFi Locked',
};
export function accountName(account: string): string {
  const own = account.replace(/\s+(?:binance|okx)$/i, '').trim() || account.trim();
  return ACCOUNT_NAMES[own.toLowerCase()] ?? own;
}

/** A stock's name, whole: it is the company's, not its ticker's with something after it ("Meta Platforms" is META). */
const stockName = (a: AssetDTO, code: string) => a.name.trim() || code;

const isExchangeAsset = (a: AssetDTO) => a.isBinanceAsset || a.isOkxAsset || a.isCcxtAsset;

/** The name a holding's row shows (see rowName). One read from an address is named by its coin ("Tether Gold"),
 *  not by the network it is on (its name says "XAUT Ethereum 0x…"): the network is the badge on its icon (see
 *  holdingNetwork). One of an exchange, by its account and its coin ("Spot · Tether USD", see accountName). The
 *  coin's code where its name isn't known. A stock, by its whole name (see stockName). */
export function holdingRowName(a: AssetDTO, code: string, fullName?: string): string {
  if (kindOf(a) === 'stock') return stockName(a, code);
  const coin = fullName?.trim() || code;
  if (isAddressAsset(a)) return coin;
  // an exchange's: its account, then its coin ("Spot · Tether USD"); what doesn't fit ends in "…"
  if (isExchangeAsset(a)) {
    // (a long ticker too comes after its account, not in front of it)
    const account = nameRest(a.name, code, false);
    return account ? `${accountName(account)} · ${coin}` : coin;
  }
  return rowName(nameWithAddress(a, true), code, fullName);
}

/** A holding's name without its coin, where its ticker is said beside it (the donut's centre, over its amount):
 *  an exchange's account ("Futures USD-M"), its own name ("Cold storage"); empty for one its coin names alone
 *  (an address's, where the name of the address says which it is). */
export function holdingOwnName(a: AssetDTO, code: string): string {
  if (kindOf(a) === 'stock') return stockName(a, code);
  if (isAddressAsset(a)) return '';
  if (isExchangeAsset(a)) {
    const account = nameRest(a.name, code, false);
    return account ? accountName(account) : '';
  }
  const rest = nameRest(nameWithAddress(a, true), code);
  return rest ? shortenAddresses(rest) : '';
}

/** The network a holding read from an address is on, for the badge on its icon: its name and mark. */
export const holdingNetwork = (a: AssetDTO) => (isAddressAsset(a) ? networkOf(a.chainId) : undefined);

/** Names of well-known coins, in place of CoinGecko's: where it has the code for a name (WETH, USDC), names the
 *  coin by its network (ETH "Ethereum"), or adds a note (POL "POL (ex-MATIC)"). Names a contract gives are no
 *  better: they differ from network to network (USDT "Tether USD", "TetherToken", "USDT0"). Also those of coins
 *  CoinGecko has no coin of its own for (WXDAI: searched under a symbol of its own, see nativeCoins). */
const COIN_NAMES: { readonly [code: string]: string } = {
  ETH: 'Ether', WETH: 'Wrapped Ether', USDT: 'Tether USD', USDC: 'USD Coin', DAI: 'Dai',
  POL: 'Polygon', MATIC: 'Polygon (MATIC)', XDAI: 'xDAI', WXDAI: 'Wrapped xDAI',
};

/** CoinGecko's name without the note at its end: "POL (ex-MATIC)", "Gram (prev. Toncoin)". One whose brackets
 *  aren't a note of their own ("Foo (Bar (Baz))", "(X)") stays as it is. */
const withoutNote = (name: string) => {
  const m = /^(.*\S)\s+\(([^()]*)\)\s*$/.exec(name);
  return m && !/[()]/.test(m[1].replace(/\([^()]*\)/g, '')) ? m[1] : name;
};

/** A currency's full name, for a row whose holding is named only by its code: "Ukrainian hryvnia"
 *  for a fiat one, the coin's name ("Bitcoin": COIN_NAMES', else the CoinGecko list's) for a crypto one. By the
 *  holding's kind, so a coin whose ticker is also a fiat code (BOB, ALL) isn't named as the fiat. */
export function currencyFullName(
  code: string, kind: AssetKind, coins?: { [symbol: string]: { name?: string } } | null,
): string | undefined {
  const own = <T,>(map: { [k: string]: T } | null | undefined, key: string) =>
    (map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
  const listed = (name: string | undefined) => (name ? withoutNote(name) : undefined);
  // (a stock is called what it was added as)
  if (kind === 'stock') return undefined;
  const name = kind === 'fiat'
    ? fiatCurrencies.getByStringCode(code.toUpperCase())?.name
    : own(COIN_NAMES, code.toUpperCase()) ?? listed(own(coins, code.toUpperCase())?.name);
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : undefined;
}
