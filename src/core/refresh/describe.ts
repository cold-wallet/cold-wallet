// describe.ts — how a refresh button looks and what its tooltip says, from the refresh status.
import {
    activeOver,
    activeUnder,
    blockedUntil,
    errorsOver,
    errorsUnder,
    isActive,
    isUnder,
    RefreshStatus,
    retryAt,
    ScopeError,
    stateOf,
} from "./refreshState";
import {refreshMinGap, refreshRetryDelays, scopeLabel, sourceLabelOf} from "./scopes";
import {isAddressScope} from "./scopeKeys";
import {refusalText} from "../integrations/connecting";
import {accountTitleOf} from "../integrations/ccxt/exchangeAccounts";

export interface ButtonView {
    /** something it covers is loading, or failed and will be retried */
    spinning: boolean;
    /** warn: a part failed and is being retried; error: a part won't load until something changes */
    tone: 'idle' | 'warn' | 'error';
    /** a rate limit holds the next request until then (0: a click works now) */
    blockedUntil: number;
    title: string;
}

/** "just now", "40 s ago", "3 min ago", "2 h ago" */
export function ago(at: number, now: number): string {
    const s = Math.max(0, Math.round((now - at) / 1000));
    if (s < 10) return 'just now';
    if (s < 60) return `${s} s ago`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    return `${Math.round(m / 60)} h ago`;
}

const seconds = (ms: number) => `${Math.max(1, Math.ceil(ms / 1000))} s`;

type KeyedError = ScopeError & { key: string };

/** What is said of it: the reason, where it is known. */
const saidOf = (e: KeyedError): string => (e.why ? refusalText(e.why, sourceLabelOf(e.key.split('/')[0]), 'keys', accountTitleOf(e.key)) : e.message);

/** A retry the button doesn't colour (see ScopeError.quiet): it reads as loading. */
const loudRetry = (e: ScopeError) => e.kind === 'retry' && !e.quiet;

/** `source`: the prefix a quiet retry's own words get where several sources share a tooltip */
function errorLines(status: RefreshStatus, errors: KeyedError[], now: number, label: (key: string) => string,
                    source: (key: string) => string = () => ''): string[] {
    const lines: string[] = [];
    const when = (e: KeyedError) => {
        const at = retryAt(stateOf(status, e.key), refreshMinGap(e.key), refreshRetryDelays(e.key));
        // (a part retried with the whole, such as one Monobank account, is on its way with it)
        const running = Object.entries(status).some(([k, s]) => isUnder(e.key, k) && s.running > 0);
        return running ? 'retrying now' : `retrying in ${seconds(at - now)}`;
    };
    // (the reasons name the source themselves)
    const named = (e: KeyedError) => (e.why ? saidOf(e) : `${label(e.key)}: ${e.message}`);
    const next = (e: KeyedError) => retryAt(stateOf(status, e.key), refreshMinGap(e.key), refreshRetryDelays(e.key));
    // What is said the same of several parts is one line, with the first retry: a reason they share, or a quiet
    // retry, which doesn't say which part it is (many tokens of a network that doesn't answer).
    const retried = (which: KeyedError[], said: (e: KeyedError) => string) => {
        const first = new Map<string, KeyedError>();
        which.forEach(e => {
            const other = first.get(said(e));
            if (!other || next(e) < next(other)) first.set(said(e), e);
        });
        [...first].slice(0, 3).forEach(([words, e]) => lines.push(`${words} · ${when(e)}`));
    };
    retried(errors.filter(loudRetry), e => (e.why ? saidOf(e) : `${label(e.key)} failed: ${e.message}`));
    retried(errors.filter(e => e.kind === 'retry' && e.quiet), e => `${source(e.key)}${e.message}`);
    errors.filter(e => e.kind === 'fatal').slice(0, 3).forEach(e => {
        lines.push(`${named(e)}${e.quiet ? '' : ' · check this connection in Settings'}`);
    });
    errors.filter(e => e.kind === 'unavailable' && e.why).forEach(e => lines.push(named(e)));
    const unavailable = errors.filter(e => e.kind === 'unavailable' && !e.why).map(e => label(e.key));
    if (unavailable.length) lines.push(`Not available: ${unavailable.join(', ')}`);
    return lines;
}

const toneOf = (errors: KeyedError[]): ButtonView['tone'] =>
    errors.some(e => e.kind === 'fatal' && !e.quiet) ? 'error' : errors.some(loudRetry) ? 'warn' : 'idle';

/** Market data (prices, rates): shared by everyone, nothing the user can act on. */
const isMarket = (key: string) => key.startsWith('prices/');

/** "Updated just now", plus the part that lags when it is over a minute behind the rest
 *  ("· Locked Simple Earn 4 min ago"), so a source refreshed a moment ago doesn't read as stale. */
function updatedLine(status: RefreshStatus, keys: string[], now: number, label: (key: string) => string): string | null {
    const loaded = keys.map(k => [k, stateOf(status, k).lastSuccessAt] as const).filter(([, at]) => at > 0);
    if (!loaded.length) return null;
    const newest = Math.max(...loaded.map(([, at]) => at));
    const [oldestKey, oldest] = loaded.reduce((a, b) => (b[1] < a[1] ? b : a));
    const lag = newest - oldest > 60_000 && keys.length > 1 ? ` · ${label(oldestKey)} ${ago(oldest, now)}` : '';
    return `Updated ${ago(newest, now)}${lag}`;
}

/** The header button: everything. It spins for the connected sources and for prices the user is
 *  waiting for (the first load, a click), not for the quiet price polls every few seconds. Failed
 *  prices don't colour it: the dashboard already says which holdings lack a price or may be
 *  outdated, and there is nothing to do about them. `sourceOf`: what the dashboard calls the source of a
 *  scope (MetaMask's addresses are "MetaMask" there, see sourceNames). */
export function headerView(status: RefreshStatus, now: number, sourceOf: (key: string) => string = sourceLabelOf): ButtonView {
    const entries = Object.entries(status);
    // a quiet retry waiting for its turn spins only its own source's button (the tooltip still says it)
    // (market data that failed, and is tried again, spins no more: an exchange that turns the device away, as
    // Binance does in the US, would every minute)
    const spinning = entries.some(([k, s]) => isMarket(k)
        ? s.running > 0 && (s.loud || (s.lastSuccessAt === 0 && s.failures === 0))
        : isActive(s) && !(s.running === 0 && s.error?.quiet));
    const errors = errorsUnder(status, '').filter(e => !isMarket(e.key) && (e.kind !== 'unavailable' || e.why));
    const lines: string[] = [spinning && !errors.some(loudRetry) ? 'Updating…' : 'Refresh all'];
    lines.push(...errorLines(status, errors, now, (k) => `${sourceOf(k)} · ${scopeLabel(k)}`,
        (k) => `${sourceOf(k)}: `));
    const newest = Math.max(0, ...entries.map(([, s]) => s.lastSuccessAt));
    if (newest) lines.push(`Updated ${ago(newest, now)}`);
    return {spinning, tone: toneOf(errors), blockedUntil: 0, title: lines.join('\n')};
}

/** Some balances aren't in yet: a part of a source that hasn't loaded since the page opened is on its first
 *  try. Not one that has failed (it may keep failing, quietly: an account Monobank can't read; its button
 *  says so), nor a source that has loaded being loaded again (a poll every minute, a click): its balances
 *  stay on the dashboard meanwhile. */
export function balancesComing(status: RefreshStatus): boolean {
    return Object.entries(status).some(([k, s]) => !isMarket(k) && s.lastSuccessAt === 0 && s.running > 0 && s.failures === 0);
}

/** The button of a whole source ("binance", "ccxt:kraken"). Its refresh state is under its key, or under
 *  `parts` where it is made of others' (MetaMask: the addresses it gives here, each under its own). `name`:
 *  as the dashboard calls it (an address, by its name), where that isn't by its key. `label`: what
 *  its parts are called (MetaMask's, of several addresses: see sourceNames). */
export function sourceView(status: RefreshStatus, prefix: string, now: number, parts: string[] = [prefix],
                           name = sourceLabelOf(prefix), label: (key: string) => string = scopeLabel): ButtonView {
    if (prefix === '') return headerView(status, now);
    const keys = Object.keys(status).filter(k => parts.some(p => isUnder(k, p)));
    const spinning = parts.some(p => activeUnder(status, p));
    const errors = parts.flatMap(p => errorsUnder(status, p)).sort((a, b) => b.at - a.at);
    // a source waits out its rate limit only when every part of it does (Monobank: its only part)
    const waits = keys.map(k => blockedUntil(stateOf(status, k), now, refreshMinGap(k)));
    const blocked = keys.length > 0 && waits.every(w => w > 0) ? Math.min(...waits) : 0;

    const lines: string[] = [];
    if (blocked) lines.push(`${name} allows one update per minute · available in ${seconds(blocked - now)}`);
    else if (spinning && !errors.some(loudRetry)) lines.push(`Updating ${name}…`);
    else lines.push(`Refresh ${name}`);
    lines.push(...errorLines(status, errors, now, label));
    const updated = updatedLine(status, keys, now, label);
    if (updated) lines.push(updated);
    return {spinning, tone: toneOf(errors), blockedUntil: blocked, title: lines.join('\n')};
}

/** The button of one holding: its own scope, plus the section / source above it. */
export function assetView(status: RefreshStatus, scope: string, now: number): ButtonView {
    const spinning = activeOver(status, scope);
    const errors = errorsOver(status, scope);
    const blocked = blockedUntil(stateOf(status, scope), now, refreshMinGap(scope));
    // loaded by itself or with the section / account above it, whichever was later
    const last = Math.max(0, ...Object.entries(status).filter(([k]) => isUnder(scope, k)).map(([, s]) => s.lastSuccessAt));
    const lines: string[] = [];
    if (blocked) lines.push(`${scopeLabel(scope)} can be updated once a minute · available in ${seconds(blocked - now)}`);
    else if (spinning && !errors.some(loudRetry)) lines.push('Updating…');
    else lines.push(scope.split('/').length > 2 || isAddressScope(scope) ? 'Refresh balance' : `Refresh ${scopeLabel(scope)}`);
    lines.push(...errorLines(status, errors, now, scopeLabel));
    if (last) lines.push(`Updated ${ago(last, now)}`);
    return {spinning, tone: toneOf(errors), blockedUntil: blocked, title: lines.join('\n')};
}
