// ui/portfolio.ts — pure selectors deriving the new dashboard's view models from
// the real AssetDTO[] + PriceService (USD via priceService.usdOf, by each holding's type). No mechanics here.
import AssetDTO, { AssetType, isAddressAsset } from '../domain/AssetDTO';
import PriceService from '../services/PriceService';
import { assetColor, assetSource, assetSym, currencyFullName, holdingOwnName, holdingRowName, isManual, nameWithAddress, rowName, type SourceMeta } from './visual';
import { CLASS_COLORS, HEAT, heatColor, ringColors } from './palette';
import type { HoldingChange } from '../history/totalChange';
import { kindOf, KIND_NAMES, KINDS, type AssetKind } from '../domain/currencyKind';

export interface Valued {
  asset: AssetDTO;
  id: string;
  code: string;
  kind: AssetKind;
  usd: number;
  source: SourceMeta;
  manual: boolean;
  color: string;
  sym: string;
  scale: number;
  unitUsd: number;
  /** a USD price is known; without one `usd` is 0 and the holding is left out of every total */
  priced: boolean;
  /** its price is only about what it is worth (see PriceService.isApproximate) */
  approx: boolean;
  /** no price yet, but one may still arrive (shown as loading, not as "no price") */
  pending: boolean;
}

export interface ClassSlice { key: AssetKind; label: string; usd: number; pct: number; color: string; }
export interface AssetSlice { key: string; label: string; kind: string; usd: number; pct: number; color: string; }
export interface ArcSeg {
  a0: number; a1: number; usd: number; pct: number; color: string; label: string; key: string;
  [k: string]: unknown;
}
export interface ChartData { leafSegs: ArcSeg[]; curSegs: ArcSeg[]; typeSegs: ArcSeg[]; }
export interface SidebarGroup {
  k: string; label: string; mark: string; tint: string; icon: string | null; items: Valued[]; sum: number;
  /** holdings in it without a price: `sum` leaves them out */
  unpriced: number;
  /** some of those may still get one */
  pending: boolean;
}
export interface SourceBar { key: string; usd: number; pct: number; label: string; mark: string; tint: string; icon: string | null; }

function usdOf(ps: PriceService, a: AssetDTO): number {
  const v = ps.usdOf(a.currency, kindOf(a), +a.amount);
  return isFinite(v) ? v : 0;
}

/** USD for 1 unit of a currency held as `kind` is known (PriceService answers 0, NaN or Infinity when
 *  a rate is missing). */
export function isPriced(currency: string, ps: PriceService, kind: AssetKind): boolean {
  const unit = ps.usdOf(currency, kind);
  return isFinite(unit) && unit > 0;
}

// Per-currency display precision. Show only as many decimals as carry weight: the smallest
// shown unit must be worth at least SIGNIFICANCE_USD (1¢), so a $1 stablecoin gets 2 decimals,
// pricier coins more, BTC ~7, and a coin under 10¢ none (123,456,789 PEPE, not …,789.12). Never
// more than the currency's own precision (an exchange's, kept as the holding's scale). Fiat keeps
// its own scale; unknown-price coins fall back to that precision too.
const SIGNIFICANCE_USD = 0.01;
const MIN_CRYPTO_SCALE = 0;
const MAX_CRYPTO_SCALE = 8;

export function displayScale(asset: AssetDTO, ps: PriceService): number {
  const fallback = asset.decimalScale || (asset.type === AssetType.fiat ? 2 : 8);
  if (asset.type === AssetType.fiat) return fallback;
  const unit = ps.usdOf(asset.currency, kindOf(asset)); // USD per 1 unit
  if (!isFinite(unit) || unit <= 0) return fallback;
  const d = Math.floor(Math.log10(unit / SIGNIFICANCE_USD));
  return Math.min(MAX_CRYPTO_SCALE, fallback, Math.max(MIN_CRYPTO_SCALE, d));
}

/** USD per 1 unit — 0 for fiat or unknown price. Gates the "<0.01 TICKER" dust floor: a token
 *  whose 0.01-unit step is worth < 1¢ collapses its dust digits, but fiat never does. */
export function unitUsdOf(asset: AssetDTO, ps: PriceService): number {
  if (asset.type === AssetType.fiat) return 0;
  const u = ps.usdOf(asset.currency, kindOf(asset));
  return isFinite(u) && u > 0 ? u : 0;
}

/** Attach USD value + source + visual metadata to every asset. When `hideMetaMaskDust` is on,
 *  drop MetaMask holdings worth < $0.01 and those no source prices (dust / price-less scam
 *  tokens) — but not one whose price may still arrive (`pricePending`): a real token mustn't
 *  vanish while prices load. Filtering here, the one point where USD is known, hides them
 *  consistently across totals, charts, legend and by-source. */
export function valueAssets(
  assets: AssetDTO[],
  ps: PriceService,
  hideMetaMaskDust = false,
  pricePending: (currency: string, kind: AssetKind) => boolean = () => false,
  /** the sources on now, by key (see groupSources): a balance typed in is listed in one it was put in */
  sources?: ReadonlyMap<string, SourceMeta>,
): Valued[] {
  const priced: Record<string, boolean> = {};
  const valued: Valued[] = assets.map((a) => {
    const kind = kindOf(a);
    const known = (priced[kind + ':' + a.currency] ??= isPriced(a.currency, ps, kind));
    return {
      asset: a,
      id: a.id,
      code: a.currency,
      kind,
      usd: known ? usdOf(ps, a) : 0,
      priced: known,
      approx: known && ps.isApproximate(a.currency, kind),
      pending: !known && pricePending(a.currency, kind),
      source: assetSource(a, sources),
      manual: isManual(a),
      color: assetColor(a.currency),
      sym: assetSym(a.currency),
      scale: displayScale(a, ps),
      unitUsd: unitUsdOf(a, ps),
    };
  });
  return hideMetaMaskDust
    ? valued.filter((v) => !(isAddressAsset(v.asset) && (v.priced ? v.usd < 0.01 : !v.pending)))
    : valued;
}

export function totalUsd(v: Valued[]): number {
  return v.reduce((s, h) => s + h.usd, 0);
}

/** The split by kind (fiat, crypto, stocks), for the stat cards and the donut's inner ring; a kind not held is nothing. */
export function classSlices(v: Valued[], total: number): ClassSlice[] {
  return KINDS.map((key) => {
    const usd = classNet(v, key);
    return { key, label: KIND_NAMES[key], usd, pct: total ? (usd / total) * 100 : 0, color: CLASS_COLORS[key] };
  });
}

/** The classes the portfolio holds: a holding worth something, or one whose price isn't known yet.
 *  A debt alone (a card spent into its credit line) doesn't make a class: it counts in the sums.
 *  A portfolio of nothing but debts has the classes of its debts. */
export function heldClasses(classes: ClassSlice[], v: Valued[]): ClassSlice[] {
  const held = classes.filter((c) => v.some((h) => h.kind === c.key && (h.usd > 0 || !h.priced)));
  // nothing but debts: the classes those are in
  return held.length ? held : classes.filter((c) => v.some((h) => h.kind === c.key));
}

/** A class's sum as the total counts it: debts included. */
export function classNet(v: Valued[], kind: string): number {
  return v.filter((h) => h.kind === kind).reduce((s, h) => s + h.usd, 0);
}

/** The classes by the sums their cards say, the biggest first; of equal ones, in their usual order. */
export const classesByWorth = (classes: ClassSlice[], v: Valued[]): ClassSlice[] =>
  classes.map((c) => ({ c, net: classNet(v, c.key) })).sort((a, b) => b.net - a.net).map((x) => x.c);

/** A card's bar: its biggest currencies, the rest as one "other" segment, so that a wallet of
 *  dozens of tokens still shows its proportions (each segment needs a few pixels and a gap). */
export const BAR_SEGMENTS = 7;
export interface BarSegment { key: string; label: string; usd: number; color: string }
export function barSegments(parts: BarSegment[], max = BAR_SEGMENTS): BarSegment[] {
  const sorted = [...parts].filter((p) => p.usd > 0).sort((a, b) => b.usd - a.usd);
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), {
    key: '__other', label: rest.map((p) => p.label).join(', '),
    usd: rest.reduce((s, p) => s + p.usd, 0), color: 'var(--line-2)',
  }];
}

/** A currency in the charts: its kind and code, so a coin with a fiat's ticker (ALL) isn't the fiat. */
export const currencyKey = (h: { kind: string; code: string }): string => h.kind + ':' + h.code;

/** The holdings in the order of the ring: by currency, the biggest of each first. */
const ringOrder = (v: Valued[], currencies: { key: string }[]): Valued[] =>
  currencies.flatMap((c) => v.filter((h) => currencyKey(h) === c.key).sort((a, b) => b.usd - a.usd));

/** Per-currency aggregates, fiat-first then by value. A currency has the color of its biggest holding. */
export function assetSlices(v: Valued[], total: number): AssetSlice[] {
  const map: Record<string, AssetSlice> = {};
  v.forEach((h) => {
    const key = currencyKey(h);
    if (!map[key]) map[key] = { key, label: h.code, kind: h.kind, usd: 0, pct: 0, color: h.color };
    map[key].usd += h.usd;
  });
  const arr = Object.values(map).map((a) => ({ ...a, pct: total ? (a.usd / total) * 100 : 0 }));
  const rank = (a: AssetSlice) => KINDS.indexOf(a.kind as AssetKind);
  arr.sort((a, b) => (rank(a) - rank(b)) || (b.usd - a.usd));
  const ring = ringOrder(v, arr);
  const colors = ringColors(ring.map((h) => h.usd));
  arr.forEach((a) => { a.color = colors[ring.findIndex((h) => currencyKey(h) === a.key)]; });
  return arr;
}

/** Amounts added up, to as many decimals as the most precise of them has: no float leftovers
 *  ("7096.620000000001" for 3651.78 + 3444.84). */
export function sumAmounts(amounts: string[]): string {
  const sum = amounts.reduce((s, a) => s + Number(a), 0);
  // (one in scientific notation, "1e-7": as it adds up)
  if (amounts.some((a) => /e/i.test(a))) return String(sum);
  return sum.toFixed(Math.min(20, Math.max(0, ...amounts.map((a) => (a.split('.')[1] ?? '').length))));
}

/** A slice is drawn at least this wide (degrees), where the others leave room for it: thinner, it would be
 *  all gap (the slices' separators are 2px), not seen at all; so, a line of its colour on a donut 240px wide
 *  and up, without making a tiny holding look like more. */
export const MIN_SLICE_DEG = 1.5;
/** The most of the chart that holdings drawn bigger than their share take together, the donut's and the
 *  treemap's: many tiny ones each get less. So a real holding is never drawn more than a tenth smaller than
 *  it is (60% as 54% at worst; at a fifth, 48%), and 24 tiny ones still keep their 1.5° each. */
export const MAX_WIDENED_SHARE = 0.1;
const MAX_WIDENED_DEG = 360 * MAX_WIDENED_SHARE;

/** Each holding's slice in degrees: its share of 360°, and one too small to be seen as wide as
 *  MIN_SLICE_DEG, the room taken from the others by their shares. Among many tiny ones each gets less, so
 *  that they take MAX_WIDENED_DEG together at most; one that is wide enough as it is keeps its share (scaled
 *  with the others), never drawn as thin as dust. Its own share (pct) and worth stay as they are; one worth
 *  nothing takes no room. */
export function sliceDegrees(usd: number[], total: number): number[] {
  const raw = usd.map((u) => (total && u > 0 ? (u / total) * 360 : 0));
  const sorted = raw.filter((r) => r > 0).sort((a, b) => a - b);
  /** the scale of the slices wide enough, and how many are widened to `min` (the smallest ones) */
  const fill = (min: number) => {
    let rest = sorted.reduce((sum, r) => sum + r, 0);
    for (let k = 0; k < sorted.length; k++) {
      const scale = (360 - k * min) / rest;
      if (sorted[k] * scale >= min) return { scale, k };
      rest -= sorted[k];
    }
    return null;
  };
  let min = MIN_SLICE_DEG;
  let at = fill(min);
  // (so many tiny ones that not all of them can have MIN_SLICE_DEG: they share the cap from the start)
  if (!at) {
    min = MAX_WIDENED_DEG / sorted.filter((r) => r < MIN_SLICE_DEG).length;
    at = fill(min);
  }
  // fewer widened at a lower minimum: it stays where the cap first put it (no higher, no cycling)
  for (let round = 0; at && at.k * min > MAX_WIDENED_DEG + 1e-9 && round < 8; round++) {
    min = MAX_WIDENED_DEG / at.k;
    at = fill(min);
  }
  if (!at || !at.k) return raw;
  const { scale } = at;
  return raw.map((r) => (r > 0 ? Math.max(r * scale, min) : 0));
}

/** 3-level donut data: Type → Currency → Holding. A holding is called as its row in the list is (`nameOf`, by
 *  default without its coin's full name: see holdingRowName), in every chart. */
/** A holding named on a treemap's tile, with its coin by its ticker and its name ("ETH Ether", "Futures USD-M ·
 *  USDC USD Coin"): the amount under it has no code. As its ticker alone where the coin's name isn't known. */
function tileName(h: Valued, coin: string | undefined): string {
  const name = coin?.trim();
  return holdingRowName(h.asset, h.code, name && name !== h.code ? `${h.code} ${name}` : undefined);
}

export function chartData(v: Valued[], assets: AssetSlice[], classes: ClassSlice[], total: number,
                          nameOf: (h: Valued) => string = (h) => holdingRowName(h.asset, h.code),
                          coinOf: (h: Valued) => string | undefined = () => undefined): ChartData {
  const classColor = Object.fromEntries(classes.map((c) => [c.key, c.color]));
  const curColor = Object.fromEntries(assets.map((a) => [a.key, a.color]));
  const ordered = ringOrder(v, assets);
  const colors = ringColors(ordered.map((h) => h.usd));

  // (a currency's or a type's slice spans its holdings': theirs widened, it is too)
  const degrees = sliceDegrees(ordered.map((h) => h.usd), total);
  let acc = 0;
  const leafSegs: ArcSeg[] = ordered.map((h, i) => {
    const a0 = acc;
    acc += degrees[i];
    const a1 = acc;
    return {
      a0, a1, usd: h.usd, pct: total ? (h.usd / total) * 100 : 0, color: colors[i],
      label: h.code, key: 'hold:' + h.id, id: h.id, code: h.code, kind: h.kind, cur: currencyKey(h), srcLabel: h.source.label,
      amount: h.asset.amount, scale: h.scale, unitUsd: h.unitUsd,
      fullName: nameOf(h),
      // and with its coin by its ticker ("Spot · BTC", "BTC"), where its code is beside it: a treemap's tile
      short: holdingRowName(h.asset, h.code),
      // and with its ticker and its coin's name ("Spot · BTC Bitcoin", "ETH Ether"): a tile's, where that fits
      tile: tileName(h, coinOf(h)),
      // and without its coin, over its amount, which says its ticker: the donut's centre
      own: holdingOwnName(h.asset, h.code),
    };
  });

  type Group = ArcSeg & { _k: string; _leaves: ArcSeg[] };
  const group = (keyFn: (l: ArcSeg) => string, mk: (l: ArcSeg) => Partial<ArcSeg>): Group[] => {
    const segs: Group[] = [];
    let cur: Group | null = null;
    leafSegs.forEach((l) => {
      const k = keyFn(l);
      if (!cur || cur._k !== k) {
        cur = { _k: k, _leaves: [], a0: l.a0, a1: l.a1, usd: 0, pct: 0, color: '#888', label: '', key: '', ...mk(l) } as Group;
        segs.push(cur);
      }
      const c = cur as Group;
      c.a1 = l.a1;
      c.usd += l.usd;
      c._leaves.push(l);
    });
    return segs.map((s) => ({ ...s, pct: total ? (s.usd / total) * 100 : 0 }));
  };
  // (the grouping's own fields go no further)
  const done = ({ _k, _leaves, ...s }: Group): ArcSeg => { void _k; void _leaves; return s; };

  // a currency's slice also says how much of it there is, in it (one holding's amount as it is)
  const curSegs = group((l) => l.cur as string, (l) => ({ key: 'cur:' + l.cur, label: l.code as string, color: curColor[l.cur as string] || '#888' }))
    .map((g) => ({
      ...done(g),
      amount: g._leaves.length === 1 ? g._leaves[0].amount : sumAmounts(g._leaves.map((l) => String(l.amount))),
      scale: Math.max(...g._leaves.map((l) => Number(l.scale))), unitUsd: g._leaves[0].unitUsd,
    }));
  const typeSegs = group((l) => l.kind as string, (l) => ({ key: 'type:' + l.kind, label: KIND_NAMES[l.kind as AssetKind], color: classColor[l.kind as string] })).map(done);
  return { leafSegs, curSegs, typeSegs };
}

/** What the search finds a holding by, besides its currency, source and name: the name its row
 *  shows ("fop", "Bitcoin" for one named "BTC") and its currency's full name, so "bitcoin" finds
 *  "BTC Spot" too. `coins`: the CoinGecko list, for crypto names. */
export function searchNames(h: Valued, coins?: { [symbol: string]: { name?: string } } | null): string {
  const full = currencyFullName(h.code, h.kind, coins);
  // and the coin's name in the CoinGecko list, where the one shown is another ("Ethereum" for "Ether") or
  // has its note left out ("POL (ex-MATIC)"): the names people know it by
  const code = h.code.toUpperCase();
  const listed = h.kind === 'crypto' && coins && Object.prototype.hasOwnProperty.call(coins, code) ? coins[code]?.name ?? '' : '';
  return [holdingRowName(h.asset, h.code, full), rowName(nameWithAddress(h.asset), h.code, full), full ?? '', listed].join(' ');
}

/** Sidebar list grouped by source, filtered by the search query: a holding is found by its currency,
 *  its source, its name, and the name its row shows (`nameOf`, e.g. "Bitcoin" for one named "BTC"). */
export function sidebarGroups(v: Valued[], query: string, nameOf?: (h: Valued) => string): SidebarGroup[] {
  const q = query.toLowerCase();
  const filtered = v.filter((h) => {
    if (!query) return true;
    // (an exchange by its id too: "binanceus" as well as "Binance.US")
    return [h.code, h.source.label, h.source.key.startsWith('ccxt:') ? h.source.key.slice(5) : '', h.asset.name, nameOf?.(h) ?? '']
      .some((text) => text.toLowerCase().includes(q));
  });
  const by: Record<string, Valued[]> = {};
  filtered.forEach((h) => { (by[h.source.key] ||= []).push(h); });
  const out: SidebarGroup[] = Object.entries(by).map(([k, items]) => {
    items.sort((a, b) => b.usd - a.usd);
    const sum = items.reduce((s, h) => s + h.usd, 0);
    const s = items[0].source;
    const unpriced = items.filter((h) => !h.priced);
    return { k, label: s.label, mark: s.mark, tint: s.tint, icon: s.icon, items, sum, unpriced: unpriced.length, pending: unpriced.some((h) => h.pending) };
  });
  out.sort((a, b) => b.sum - a.sum);
  return out;
}

/** "By source" overview bars. */
export function sourceBreakdown(v: Valued[], total: number): SourceBar[] {
  const by: Record<string, { usd: number; s: SourceMeta }> = {};
  v.forEach((h) => {
    if (!by[h.source.key]) by[h.source.key] = { usd: 0, s: h.source };
    by[h.source.key].usd += h.usd;
  });
  return Object.entries(by)
    .map(([key, { usd, s }]) => ({ key, usd, pct: total ? (usd / total) * 100 : 0, label: s.label, mark: s.mark, tint: s.tint, icon: s.icon }))
    .sort((a, b) => b.usd - a.usd);
}

/** The change view's tiles: the holdings' tiles, each colored by its change (see HoldingChange, by id) on a
 *  scale the same both ways, its ends the biggest gain and the biggest loss: a loss half the biggest gain is
 *  as red as a gain half of it is green. A holding new since is a gain of its whole worth: the full green,
 *  and left out of the scale (one bought today would make every other change look like none). One whose
 *  change isn't known is as one without a change; one of a source the point lacks (`notLoaded`, by id) is
 *  marked so (`notLoaded`), to say so. */
export function changeSegs(leafSegs: ArcSeg[], parts: Map<string, HoldingChange>, notLoaded: Set<string> = new Set()): ArcSeg[] {
  const most = mostChange(leafSegs.map((l) => parts.get(l.id as string)));
  return leafSegs.map((l) => {
    const delta = parts.get(l.id as string);
    return { ...l, color: heatOf(delta, most), delta, ...(!delta && notLoaded.has(l.id as string) ? { notLoaded: true } : {}) };
  });
}

/** the end of the change view's scale: the biggest change of those known, new holdings left out */
const mostChange = (parts: (HoldingChange | undefined)[]) =>
  Math.max(0, ...parts.filter((p): p is HoldingChange => !!p && !p.isNew && isFinite(p.change)).map((p) => Math.abs(p.change)));
/** a tile's color in the change view, on that scale */
const heatOf = (delta: HoldingChange | undefined, most: number) =>
  !delta ? HEAT.none : delta.isNew ? HEAT.gain : heatColor(most ? delta.change / most : 0);

/** Several holdings' changes as one, as the total's is counted: what they gained or lost together, in % of
 *  what they were worth together then. Those whose change isn't known are left out; none known: none. */
export function combinedChange(parts: (HoldingChange | undefined)[]): HoldingChange | undefined {
  const known = parts.filter((p): p is HoldingChange => !!p);
  if (!known.length) return undefined;
  const change = known.reduce((s, p) => s + p.change, 0), then = known.reduce((s, p) => s + p.then, 0);
  return { change, then, pct: then > 0 ? (change / then) * 100 : null, isNew: known.every((p) => p.isNew) };
}

/** A holding under this share of the total (%) has, with the others as small of its type, one tile of the
 *  treemap, drawn no smaller than this share of it (laid out as the others are: a strip of it, 13 × 39 px on
 *  a phone 390px wide, may be what it gets). By share, not by size: what is in it doesn't change as the
 *  screen turns. */
export const OTHERS_PCT = 0.5;

/** The treemap's tiles: the holdings, those of a type under OTHERS_PCT, two or more, as one ("Other
 *  crypto"; "Crypto" where there is no other), its `members` the holdings in it, the biggest first. In the
 *  change view (the holdings have their `delta`) its change is theirs together (combinedChange), on the
 *  holdings' scale. The donut has none: its currencies' ring needs each holding. */
export function withOthers(leafSegs: ArcSeg[]): ArcSeg[] {
  const heat = leafSegs.some((l) => 'delta' in l);
  const most = heat ? mostChange(leafSegs.map((l) => l.delta as HoldingChange | undefined)) : 0;
  const small = (l: ArcSeg) => l.usd > 0 && l.pct < OTHERS_PCT;
  const out: ArcSeg[] = [];
  [...new Set(leafSegs.map((l) => l.kind as string))].forEach((kind) => {
    const of = leafSegs.filter((l) => l.kind === kind);
    const members = of.filter(small).sort((a, b) => b.usd - a.usd);
    if (members.length < 2) { out.push(...of); return; }
    const kept = of.filter((l) => !small(l));
    const name = KIND_NAMES[kind as AssetKind];
    const label = kept.length ? 'Other ' + name.toLowerCase() : name;
    const usd = members.reduce((s, m) => s + m.usd, 0);
    const delta = heat ? combinedChange(members.map((m) => m.delta as HoldingChange | undefined)) : undefined;
    // (none known: their source hadn't loaded then, or some of them for that and the others for no price)
    const notLoaded = heat && !delta && members.some((m) => m.notLoaded)
        ? members.every((m) => m.notLoaded) || 'some' : false;
    out.push(...kept, {
      a0: 0, a1: 0, key: othersKey(kind), id: othersKey(kind), kind, label, fullName: label, usd,
      pct: members.reduce((s, m) => s + m.pct, 0),
      // (in the treemap, as its biggest holding: one of the light ones the small take)
      color: heat ? heatOf(delta, most) : members[0].color,
      members, ...(heat ? { delta } : {}), ...(notLoaded ? { notLoaded } : {}),
    });
  });
  return out;
}
export const othersKey = (kind: string) => 'others:' + kind;
