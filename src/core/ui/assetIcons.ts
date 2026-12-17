// ui/assetIcons.ts — currency / source → bundled icon URL lookup.
// Icons live in public/asset-icons/ (same origin, never a CDN — see LICENSES.md there) and are
// fetched by <img> only when shown. A null result means "no icon": callers keep the coloured
// text chip / letter mark, so unknown currencies and exchanges render exactly as before.
import { CRYPTO_ICON_CODES, NETWORK_ICON_KEYS, ROUND_CRYPTO_ICON_CODES, SOURCE_BADGE_KEYS, SOURCE_ICON_KEYS } from './assetIcons.data';

const BASE = (import.meta.env.BASE_URL || '/') + 'asset-icons/';
const CRYPTO = new Set(CRYPTO_ICON_CODES);
const ROUND = new Set(ROUND_CRYPTO_ICON_CODES);
const SOURCES = new Set(SOURCE_ICON_KEYS);

/** True when the coin's logo is a circle (transparent corners) rather than a full square tile. */
export function isRoundCryptoIcon(code: string | null | undefined): boolean {
  return ROUND.has((code || '').trim().toUpperCase());
}

/** Coin logo for a crypto ticker. (Fiat has no image: it is drawn as a symbol tile — fiatGlyph.ts.) */
export function cryptoIconUrl(code: string | null | undefined): string | null {
  const c = (code || '').trim().toUpperCase();
  return c && CRYPTO.has(c) ? BASE + 'crypto/' + c.toLowerCase() + '.svg' : null;
}

// CCXT exchange ids that share one brand mark (futures / regional / legacy ids).
const SOURCE_ALIASES: Record<string, string> = {
  binancecoinm: 'binance',
  binanceus: 'binance',
  binanceusdm: 'binance',
  coinbaseadvanced: 'coinbase',
  coinbaseexchange: 'coinbase',
  coinbaseinternational: 'coinbase',
  gateio: 'gate',
  krakenfutures: 'kraken',
  kucoinfutures: 'kucoin',
  myokx: 'okx',
  okxus: 'okx',
  htx: 'huobi',
};

const SOURCE_BADGES = new Set(SOURCE_BADGE_KEYS);

/** The mark for the small badge on a holding: the badge variant where there is one. */
export function sourceBadgeUrl(key: string | null | undefined): string | null {
  const k = (key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const resolved = SOURCE_ALIASES[k] || k;
  return SOURCE_BADGES.has(resolved) ? BASE + 'source/' + resolved + '-badge.svg' : sourceIconUrl(key);
}

/** Icon for an integration: 'binance' | 'okx' | 'monobank' | 'metamask' or a CCXT exchange id. */
export function sourceIconUrl(key: string | null | undefined): string | null {
  const k = (key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const resolved = SOURCE_ALIASES[k] || k;
  return SOURCES.has(resolved) ? BASE + 'source/' + resolved + '.svg' : null;
}

const NETWORK_ICONS = new Set(NETWORK_ICON_KEYS);
/** The EVM networks an address's holdings are searched on: the mark of each (see build.mjs) and its name, as
 *  the holdings' names have it (viem's). */
const NETWORKS: { readonly [chainId: number]: { key: string; name: string } } = {
  1: { key: 'ethereum', name: 'Ethereum' },
  10: { key: 'optimism', name: 'OP Mainnet' },
  25: { key: 'cronos', name: 'Cronos Mainnet' },
  56: { key: 'bnb', name: 'BNB Smart Chain' },
  100: { key: 'gnosis', name: 'Gnosis' },
  130: { key: 'unichain', name: 'Unichain' },
  137: { key: 'polygon', name: 'Polygon' },
  250: { key: 'fantom', name: 'Fantom' },
  8453: { key: 'base', name: 'Base' },
  42161: { key: 'arbitrum', name: 'Arbitrum One' },
  42220: { key: 'celo', name: 'Celo' },
  43114: { key: 'avalanche', name: 'Avalanche' },
};

/** An EVM network by its chain id: its name, and its mark (null: none bundled). Undefined for one not known here. */
export function networkOf(chainId: number | null | undefined): { name: string; icon: string | null } | undefined {
  const n = chainId ? NETWORKS[chainId] : undefined;
  return n && { name: n.name, icon: NETWORK_ICONS.has(n.key) ? BASE + 'network/' + n.key + '.svg' : null };
}
