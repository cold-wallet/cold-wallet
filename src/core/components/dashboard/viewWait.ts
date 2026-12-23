// components/dashboard/viewWait.ts — what the History and Heatmap views say in place of their chart while the
// history kept here is too young for them (a wallet just made, a device just started on): when there will be
// something to show, and why. Offered from the start, they show that the history is there and grows.
import { historyPointsDrawn } from '../../history/historySeries';
import { historyReaches } from '../../history/totalChange';
import { POINT_EVERY, priceKey, type BalanceHistory } from '../../history/balanceHistory';
import type { CurrencyPick } from '../../domain/currencyKind';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** the age of a point a change may be counted from (see rungAt in totalChange) */
const CHANGE_FROM = 18 * HOUR;
const USD: CurrencyPick = { code: 'USD', kind: 'fiat' };
const isUsd = (c: CurrencyPick) => c.kind === 'fiat' && c.code === 'USD';
const HOW = 'A point is saved every 15 minutes while the wallet is open.';
const SHOWS = 'The change shows once the history is 18 hours old.';

/** What the History view says while it has no line to draw at `now` in `currency`. */
export function historyWait(history: BalanceHistory, now: number, currency: CurrencyPick): string[] {
  if (!isUsd(currency) && historyPointsDrawn(history, now, USD) >= 2) {
    return [`No history in ${currency.code} yet.`, 'Its rate is saved with each point from now on.', 'In USD, the history is all there.'];
  }
  // (a point of these 15 minutes is there: the next comes with the next quarter of an hour, the line with it)
  const slot = Math.floor(now / POINT_EVERY);
  const thisSlot = history.points.some((p) => p.at <= now && Math.floor(p.at / POINT_EVERY) === slot);
  if (!thisSlot) return ['History starts here.', HOW, 'Saving a point now…'];
  const left = (slot + 1) * POINT_EVERY - now;
  return ['History starts here.', HOW, 'The line appears ' + (left < MINUTE ? 'in under a minute.' : `in about ${Math.ceil(left / MINUTE)} min.`)];
}

/** What the Heatmap view says while there is no change to show at `now` in `currency`; null where the history
 *  already reaches far enough back (nothing to wait for: the view isn't offered). */
export function changeWait(history: BalanceHistory, now: number, currency: CurrencyPick): string[] | null {
  if (historyReaches(history, now, currency)) return null;
  if (!isUsd(currency) && historyReaches(history, now, USD)) {
    return [`No change in ${currency.code} yet.`, `The history has no ${currency.code} rate from 18 hours ago or more.`, 'In USD, the change is there.'];
  }
  const key = priceKey(currency.code, currency.kind);
  const first = history.points.find((p) => p.at <= now && (isUsd(currency) || p.prices.has(key)));
  if (!first) return [SHOWS, HOW];
  const left = first.at + CHANGE_FROM - now;
  return [SHOWS, HOW, 'The change appears ' + (left < HOUR ? 'in under an hour.' : `in about ${Math.ceil(left / HOUR)} h.`)];
}
