import StorageFactory from "../../domain/StorageFactory";
import {useEffect, useRef} from "react";
import useInterval from "../../utils/useInterval";
import UserData from "../../domain/UserData";
import ccxtConnector, {AccountRead, CcxtBalances} from "./ccxtConnector";
import {
    CCXT_ACCOUNT_KEY, CCXT_CLOCK, CCXT_CLOSED, CCXT_LETTERS, CCXT_MISSING, CCXT_NO_ANSWER, CCXT_OUR_ADDRESS, CCXT_PROXY_BUSY, CCXT_PROXY_FAILED,
    CCXT_PROXY_STOPPED, CCXT_REJECTED, CCXT_UNKNOWN_EXCHANGE, CCXT_UNSIGNED, CCXT_UNSUPPORTED, CCXT_YOUR_ADDRESS,
} from "./ccxtErrors";
import {accountScope, ExchangeAccount, exchangeAccounts, holdingAccount} from "./exchangeAccounts";
import {onDevSite} from "../../utils/devSite";
import {servesCountriesOnly, TURNED_DOWN_WAIT_MS, viaProxy} from "./exchangeProxy";
import {signsWithOwnKey} from "./signingKey";
import {ccxtName} from "./ccxtNames";
import {ccxtScope} from "../../refresh/scopeKeys";
import AssetDTO from "../../domain/AssetDTO";
import ApiResponse from "../../domain/ApiResponse";
import {RefreshTracker, useRetry, useScopedRunner} from "../../refresh/useRefreshTracker";
import {ccxtFields, Keys, sameKeys, savedKeys} from "../integrationKeys";
import {ConnectAnswer, Refusal} from "../connecting";
import {dueForPoll, FailKind, planManual, RefreshStatus, stateOf} from "../../refresh/refreshState";
import {errorKind, withoutQuery} from "../../utils/errorKind";
import {isOldVersion, LateLoadError} from "../../utils/latePart";

const USER_DATA_INTERVAL_MS = 60_000;
const exchangeOfScope = (key: string) => key.slice('ccxt:'.length).split('/')[0];
const isCcxtScope = (key: string) => key.startsWith('ccxt:');

export function ccxtFailKind(code: number): FailKind {
    return [CCXT_REJECTED, CCXT_UNKNOWN_EXCHANGE, CCXT_CLOSED, CCXT_LETTERS, CCXT_MISSING, CCXT_UNSIGNED, CCXT_UNSUPPORTED,
        CCXT_OUR_ADDRESS, CCXT_YOUR_ADDRESS, CCXT_ACCOUNT_KEY].includes(code)
        ? 'fatal' : 'retry';
}
/** The reasons that are known, apart from keys turned down and no answer. */
const WHY: Record<number, Refusal> = {
    [CCXT_UNKNOWN_EXCHANGE]: 'gone', [CCXT_CLOSED]: 'closed', [CCXT_CLOCK]: 'clock', [CCXT_LETTERS]: 'letters',
    [CCXT_MISSING]: 'missing', [CCXT_UNSUPPORTED]: 'unsupported', [CCXT_UNSIGNED]: 'unsigned',
    [CCXT_OUR_ADDRESS]: 'our-address', [CCXT_YOUR_ADDRESS]: 'your-address', [CCXT_ACCOUNT_KEY]: 'account-key',
};
/** Why it didn't go on, of `exchange`: one that answers only in the countries it serves isn't closed to browsers. */
const whyOf = (exchange: string, code: number): Refusal | undefined =>
    (code === CCXT_CLOSED && servesCountriesOnly(exchange) ? 'country'
        // (one signed with the user's own key has no secret: what can't be signed with is that key)
        : code === CCXT_UNSIGNED && signsWithOwnKey(ccxtName(exchange)) ? 'not-a-key' : WHY[code]);
/** Those that pass by themselves: said only where it is being switched on, and retried quietly once it is. */
const PASSES: Record<number, Refusal> = {
    [CCXT_NO_ANSWER]: 'no-answer', [CCXT_PROXY_FAILED]: 'proxy-failed', [CCXT_PROXY_BUSY]: 'proxy-busy', [CCXT_PROXY_STOPPED]: 'proxy-stopped',
};
/** Those the user can do nothing about. */
const NOTHING_TO_DO = [CCXT_CLOSED, CCXT_UNSUPPORTED, CCXT_UNKNOWN_EXCHANGE];

export interface CcxtAccountsData {
    [exchangeName: string]: AssetDTO[],
}

/** exchanges switched on in the wallet's saved settings */
export function savedEnabledCcxtIntegrations(userData: UserData): string[] {
    return Object.entries(userData.settings.integrations || {})
        .filter(([, integration]) => integration?.enabled)
        .map(([name]) => name)
        .sort();
}

/** The titles of an exchange's accounts not to be asked now: read lately, without a failure since, and not asked for by
 *  hand (see ExchangeAccount.every). */
export const notDue = (exchange: string, accounts: ExchangeAccount[], status: RefreshStatus, now: number, manual: boolean): string[] =>
    (manual ? [] : accounts
        .filter(({title, every}) => {
            const state = stateOf(status, accountScope(exchange, title));
            return !!every && !state.error && !!state.lastSuccessAt && now - state.lastSuccessAt < every;
        })
        .map(({title}) => title));

/** How long an exchange's overview these keys may not read is not asked for again (see exchangeOverview). */
export const OVERVIEW_AGAIN_MS = 60 * 60_000;

/** How an account was read, as far as the wallet goes: one the exchange says there is none of, though balances of it
 *  are here, wasn't read (ccxt says so too where the exchange only can't give it in this mode: OKX's 51010). */
export function accountRead(exchange: string, read: AccountRead | undefined, title: string, saved: AssetDTO[] = []): AccountRead | undefined {
    return read === 'none' && saved.some((a) => holdingAccount(exchange, a) === title) ? 'failed' : read;
}

/** Balances after a sync: each exchange that answered gets exactly what it answered (an empty
 *  list when everything was sold), one that failed keeps its last balances, and so does an account of it that
 *  couldn't be read, or wasn't asked this time (see exchangeAccounts). Answers only count
 *  for exchanges still switched on (`enabled`, as of when they land); every other exchange keeps
 *  what it has, so one switched on meanwhile keeps the balances it was switched on with. Exchanges
 *  switched off are dropped by `keepEnabledCcxt`, not here. */
export function mergeCcxtSync(
    saved: CcxtAccountsData,
    enabled: string[],
    answers: [string, CcxtBalances][],
): CcxtAccountsData {
    const next: CcxtAccountsData = { ...saved };
    answers.forEach(([exchange, response]) => {
        if (!response.success || !enabled.includes(exchange)) return;
        const unread = (a: AssetDTO) => {
            const title = holdingAccount(exchange, a);
            const read = title && accountRead(exchange, response.accounts?.[title], title, saved[exchange]);
            return !!read && read !== 'ok' && read !== 'none';
        };
        next[exchange] = [...response.result || [], ...(saved[exchange] || []).filter(unread)];
    });
    return next;
}

/** Drops the saved balances of exchanges not switched on (unchanged object when there are none). */
export function keepEnabledCcxt(saved: CcxtAccountsData, enabled: string[]): CcxtAccountsData {
    const dropped = Object.keys(saved).filter(exchange => !enabled.includes(exchange));
    if (!dropped.length) return saved;
    const next = { ...saved };
    dropped.forEach(exchange => delete next[exchange]);
    return next;
}

export default function useCcxtLoader(
    loadingUserDataAllowed: boolean,
    storageFactory: StorageFactory,
    userData: UserData,
    tracker: RefreshTracker,
) {
    const savedEnabled = savedEnabledCcxtIntegrations(userData).join(',');

    const [
        ccxtUserData,
        setCcxtUserData
    ] = storageFactory.createStorage<CcxtAccountsData>("ccxtUserData", () => ({} as CcxtAccountsData));

    // The wallet open now, for syncs that land later: one started for a wallet that was replaced
    // meanwhile is dropped, and the others count only for exchanges still switched on.
    const openWallet = useRef(userData);
    openWallet.current = userData;
    // The balances shown now, for an answer that lands later: an account said not to exist is judged on the same ones
    // its balances are kept by (see accountRead). (One exchange is asked once at a time, so the last answer's are in.)
    const shownBalances = useRef(ccxtUserData);
    shownBalances.current = ccxtUserData;

    // On the dev site, in the console: coldWalletProbe('whitebit') shows how the exchange's answers about its accounts
    // look, asked with the keys saved in the open wallet, without an amount (see accountProbe).
    useEffect(() => {
        if (!onDevSite()) return;
        const holder = window as unknown as { coldWalletProbe?: (exchange: string) => Promise<string> };
        holder.coldWalletProbe = async (exchange: string) => {
            const saved = openWallet.current.settings.integrations?.[exchange];
            if (!saved?.apiKey) throw new Error(`no keys of ${exchange} in the open wallet`);
            const found = JSON.stringify(await ccxtConnector.probeAccounts(exchange, saved.apiKey, saved.apiSecret, saved.password), null, 1);
            console.log(found);
            return found;
        };
        return () => { delete holder.coldWalletProbe; };
    }, []);

    // Balances of an exchange switched off go once its saved flag says so (also right after an
    // unlock or an import, for the settings just opened). Not while the wallet is locked: its
    // settings aren't readable then, so nothing would look switched on.
    useEffect(() => {
        if (!loadingUserDataAllowed) return;
        setCcxtUserData(saved => keepEnabledCcxt(saved, savedEnabledCcxtIntegrations(userData)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedEnabled, loadingUserDataAllowed]);

    // Syncs the exchanges switched on in the wallet. Exchanges load in parallel; each one's balances
    // and refresh button update as soon as it answers.
    const runner = useScopedRunner(tracker, false);
    /** found closed to browsers since the page was opened */
    const closed = useRef(new Set<string>());
    /** exchanges whose overview their keys may not read (see exchangeOverview): the API key it was refused to, and
     *  when. Their accounts are read one by one meanwhile; the overview is asked for again once OVERVIEW_AGAIN_MS have
     *  passed, and at once with other keys. Forgotten as the wallet is locked: nothing of its keys stays. */
    const overviewRefused = useRef(new Map<string, { key: string, at: number }>());
    const noOverview = (exchange: string, key: string) => {
        const refused = overviewRefused.current.get(exchange);
        return !!refused && refused.key === key && Date.now() - refused.at < OVERVIEW_AGAIN_MS;
    };
    useEffect(() => {
        if (!loadingUserDataAllowed) overviewRefused.current.clear();
    }, [loadingUserDataAllowed]);
    /** How an exchange's accounts beside the main one were read. One these keys may not read, or that failed with
     *  balances of it here, is said to be so; one there is none of is nothing to say (see accountRead); one that didn't answer is asked again, with the whole exchange; one not asked this time stays as it was.
     *  Each is read with the exchange and has only outcomes of its own: it is never loading by itself, and once the
     *  exchange fails (no `accounts`) that says when all are asked again. */
    const tellAccounts = (exchange: string, ticket: number, accounts: Record<string, AccountRead> | undefined, saved: AssetDTO[] = []) => {
        exchangeAccounts(exchange).forEach(({title}) => {
            const scope = accountScope(exchange, title);
            const read = accountRead(exchange, accounts?.[title], title, saved);
            if (!read) tracker.stopRetry(ticket, scope);
            else if (read === 'ok' || read === 'none') tracker.succeed(ticket, scope);
            else if (read === 'refused') tracker.fail(ticket, scope, 'Not given', 'unavailable', false, 'no-account');
            // (one with no balances here has none that may be missing or out of date: most likely one not opened, which
            // the exchange says in a way ccxt doesn't know of. It is said only where the exchange's own are looked at.)
            else if (read === 'failed') {
                if (saved.some((a) => holdingAccount(exchange, a) === title)) tracker.fail(ticket, scope, 'Not read', 'unavailable', false, 'account-failed');
                else tracker.fail(ticket, scope, 'Not read', 'unavailable');
            }
            else if (read === 'no-answer') tracker.fail(ticket, scope, 'No answer', 'retry');
        });
    };
    /** it has never given its balances here, on an earlier visit either */
    const unheard = (exchange: string) => !ccxtUserData[exchange] && !stateOf(tracker.current(), ccxtScope(exchange)).lastSuccessAt;

    const loadExchanges = (exchanges: string[], manual: boolean): Promise<void> => {
        if (!loadingUserDataAllowed) {
            return Promise.resolve();
        }
        const integrations = userData.settings.integrations || {};
        const enabled = savedEnabledCcxtIntegrations(userData).filter(e => exchanges.includes(e));
        if (!enabled.length) return Promise.resolve();
        return runner(enabled.map(ccxtScope), manual, async (keys, settle) => {
            const ticket = tracker.ticket();
            /** exchanges not asked at all, as what reads them didn't load */
            const notLoaded = new Map<string, unknown>();
            await Promise.all(keys.map(exchangeOfScope).map(exchange => ccxtConnector.loadUserData(
                exchange,
                integrations[exchange].apiKey,
                integrations[exchange].apiSecret,
                integrations[exchange].password,
                integrations[exchange].additionalSetting,
                unheard(exchange) && !closed.current.has(exchange),
                notDue(exchange, exchangeAccounts(exchange), tracker.current(), Date.now(), manual),
                noOverview(exchange, integrations[exchange].apiKey),
            ).catch((e: unknown) => {
                console.warn(`could not sync ${exchange}:`, errorKind(e));
                if (e instanceof LateLoadError) notLoaded.set(exchange, e);
                return ApiResponse.fail<AssetDTO[]>(0, withoutQuery(String(e))) as CcxtBalances;
            }).then(response => {
                const key = ccxtScope(exchange);
                const enabledNow = savedEnabledCcxtIntegrations(openWallet.current);
                // (the wallet locked or replaced meanwhile, see Settle.live; or switched off, and maybe given other
                // keys: this answer is of the ones it had)
                if (!settle.live() || !sameKeys(savedKeys(userData.settings, exchange),
                    savedKeys(openWallet.current.settings, exchange)) || !enabledNow.includes(exchange)) {
                    settle.skip(key);
                    return;
                }
                if (response.overview === 'refused') overviewRefused.current.set(exchange, {key: integrations[exchange].apiKey, at: Date.now()});
                setCcxtUserData(saved => mergeCcxtSync(saved, enabledNow, [[exchange, response]]));
                tellAccounts(exchange, ticket, response.accounts, shownBalances.current[exchange]);
                if (response.success) {
                    settle.ok(key);
                    return;
                }
                if (notLoaded.has(exchange)) {
                    // (gone from the site: only the newer version brings it, which the dashboard says)
                    const old = isOldVersion(notLoaded.get(exchange));
                    settle.fail(key, response.error || '', old ? 'fatal' : 'retry', old, old ? 'old-version' : 'not-loaded');
                    return;
                }
                // closed to browsers: looked into once, and asked on at every poll, quietly
                if (response.code === CCXT_CLOSED) closed.current.add(exchange);
                // (one that has answered since isn't closed: it just gives no answer now)
                const code = response.code === CCXT_NO_ANSWER && closed.current.has(exchange) && unheard(exchange) ? CCXT_CLOSED : response.code;
                settle.fail(key, response.error || 'Balances did not load', ccxtFailKind(code), NOTHING_TO_DO.includes(code), whyOf(exchange, code));
            })));
        });
    };

    /** An exchange switched on: its balances, asked with these keys, say whether they work. */
    const connectCcxt = async (exchange: string, keys: Keys): Promise<ConnectAnswer> => {
        let required: string[] | null;
        try {
            required = await ccxtConnector.getRequiredCredentials(exchange);
        } catch (e) {
            console.warn('could not load ccxt:', errorKind(e));
            return {refused: isOldVersion(e) ? 'old-version' : 'not-loaded'};
        }
        if (!required) return {refused: 'gone'};
        if (!ccxtFields(exchange, required)) return {refused: 'unsupported'};
        const {key = '', secret = '', pass = ''} = keys;
        const additional = userData.settings.integrations?.[exchange]?.additionalSetting ?? null;
        const response = await ccxtConnector.loadUserData(exchange, key, secret, pass || null, additional, true);
        if (!response.success) {
            return {refused: whyOf(exchange, response.code) ?? PASSES[response.code] ?? (response.code === CCXT_REJECTED ? 'rejected' : 'failed')};
        }
        return {
            take: () => {
                setCcxtUserData((saved) => ({...saved, [exchange]: response.result || []}));
                tracker.forget((k) => isCcxtScope(k) && exchangeOfScope(k) === exchange);
                // (these keys' own: refused to them, or not)
                if (response.overview === 'refused') overviewRefused.current.set(exchange, {key, at: Date.now()});
                else overviewRefused.current.delete(exchange);
                const ticket = tracker.begin([ccxtScope(exchange)], true);
                tracker.succeed(ticket, ccxtScope(exchange));
                tellAccounts(exchange, ticket, response.accounts, response.result || []);
            },
        };
    };

    // polling: every exchange switched on, except those that loaded meanwhile (a manual refresh)
    const loadCcxtUserData = () => {
        const now = Date.now();
        const status = tracker.current();
        void loadExchanges(savedEnabledCcxtIntegrations(userData)
            .filter(exchange => {
                const state = stateOf(status, ccxtScope(exchange));
                // (one what reads it didn't load for wasn't asked at all, so it turned nothing down)
                const turnedDown = state.error?.kind === 'fatal' && state.error.why !== 'old-version'
                    && viaProxy(exchange) && now - state.error.at < TURNED_DOWN_WAIT_MS;
                return !turnedDown && dueForPoll(state, now, USER_DATA_INTERVAL_MS);
            }), false);
    };
    // on start (a wallet already open), then every minute; ColdWallet also calls it right after
    // an unlock or an import, like the other exchanges
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(loadCcxtUserData, []);
    useInterval(loadCcxtUserData, USER_DATA_INTERVAL_MS);
    useRetry(tracker, '', keys => {
        const exchanges = [...new Set(keys.filter(isCcxtScope).map(exchangeOfScope))];
        if (exchanges.length) void loadExchanges(exchanges, false);
    });

    // an exchange switched off: its refresh state goes too
    useEffect(() => {
        const on = savedEnabledCcxtIntegrations(userData);
        tracker.forget(k => isCcxtScope(k) && !on.includes(exchangeOfScope(k)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedEnabled]);

    /** Manual refresh of these exchanges (default: all switched on); fresh ones answer at once. */
    const refreshCcxt = (exchanges: string[] = savedEnabledCcxtIntegrations(userData)): Promise<void> => {
        const plan = planManual(tracker.current(), exchanges.map(ccxtScope), Date.now());
        tracker.pulse(plan.fresh);
        return loadExchanges(plan.fetch.map(exchangeOfScope), true);
    };

    return {
        ccxtUserData, setCcxtUserData,
        connectCcxt,
        loadCcxtUserData,
        refreshCcxt,
    }
}
