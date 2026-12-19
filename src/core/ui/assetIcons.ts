// ui/assetIcons.ts — currency / source → bundled icon URL lookup.
// Icons live in public/asset-icons/ (same origin, never a CDN — see LICENSES.md there) and are
// fetched by <img> only when shown. A null result means "no icon": callers keep the coloured
// text chip / letter mark, so unknown currencies and exchanges render exactly as before.
import { chainIdToName } from '../integrations/metamask/MetaMaskChains';
import { CHAIN_IDS, CHAIN_NAMES } from '../integrations/chains/chainAddresses';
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
/** The mark of each network an address's holdings are read on (see build.mjs), by its chain id: the EVM ones,
 *  Tron, TON and Solana (see CHAIN_IDS). */
const NETWORK_KEYS: { readonly [chainId: number]: string } = {
  1: 'ethereum', 10: 'optimism', 25: 'cronos', 56: 'bnb', 100: 'gnosis', 130: 'unichain', 137: 'polygon',
  250: 'fantom', 8453: 'base', 42161: 'arbitrum', 42220: 'celo', 43114: 'avalanche',
  [CHAIN_IDS.tron]: 'tron', [CHAIN_IDS.ton]: 'ton', [CHAIN_IDS.solana]: 'solana',
};
const OTHER_NAMES: { readonly [chainId: number]: string } =
  { [CHAIN_IDS.tron]: CHAIN_NAMES.tron, [CHAIN_IDS.ton]: CHAIN_NAMES.ton, [CHAIN_IDS.solana]: CHAIN_NAMES.solana };

/** A network by its chain id: its name, as the holdings' names have it (viem's for an EVM one), and its mark
 *  (null: none bundled, its initial is drawn instead). Undefined for a chain that isn't known here. */
export function networkOf(chainId: number | null | undefined): { name: string; icon: string | null } | undefined {
  const name = chainId ? chainIdToName[chainId] ?? OTHER_NAMES[chainId] : undefined;
  if (!name) return undefined;
  const key = NETWORK_KEYS[chainId as number];
  return { name, icon: key && NETWORK_ICONS.has(key) ? BASE + 'network/' + key + '.svg' : null };
}
