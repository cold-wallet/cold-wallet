// marketList — when an exchange's saved market list (Binance exchangeInfo, OKX instruments: which
// coins it lists, with their precision) is loaded again. The list is big and changes slowly, so it is
// kept, but it must never quietly go stale:
// - older than a day (or saved "in the future", after the device clock went back): load it again,
//   checked on every unlock and with the regular price polling, so a tab left open for weeks keeps
//   it current too;
// - a balance in a coin the list doesn't have (a new listing): load it again at once, at most once an
//   hour; a coin still missing after that is remembered as not listed (a delisted coin left in a
//   wallet), so it doesn't cost a download on every visit;
// - a reply with hardly any coins is not saved over a good list.

/** a saved list older than this is loaded again */
export const MARKETS_TTL_MS = 24 * 3_600_000;
/** at most this often for a missing coin, or after a failed try */
export const MARKETS_MIN_GAP_MS = 3_600_000;
/** fewer coins than this is a broken reply, not a market list (Binance lists ~900, OKX ~300) */
export const MARKETS_MIN_COINS = 100;

/** the saved list is due again: older than a day, or saved after "now" */
export function marketsStale(fetchedAt: number, now: number): boolean {
    const age = now - fetchedAt;
    return age < 0 || age > MARKETS_TTL_MS;
}

/** a reply worth saving over the list we have */
export function plausibleMarkets(list: unknown): boolean {
    return !!list && typeof list === 'object' && Object.keys(list).length >= MARKETS_MIN_COINS;
}

/**
 * What the coins held on the exchange ask of its market list:
 * - 'load': some are missing and the list is over an hour old (a listing newer than the list);
 * - a list of coins to remember as not listed: missing although the list is fresh;
 * - null: nothing.
 */
export function marketsDemand(held: string[], list: Record<string, unknown>, unlisted: string[],
                              fetchedAt: number, now: number): 'load' | string[] | null {
    const missing = Array.from(new Set(held)).filter((c) => !list[c] && !unlisted.includes(c));
    if (!missing.length) return null;
    const age = now - fetchedAt;
    return age >= 0 && age < MARKETS_MIN_GAP_MS ? missing : 'load';
}
