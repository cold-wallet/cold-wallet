// integrations/connecting.ts — switching an integration on: its first real request for balances. There is no
// check apart from it: what it answers is what the wallet starts with.
import {errorsUnder, FailKind, lastSuccessUnder, RefreshStatus} from "../refresh/refreshState";
import {ccxtScope} from "../refresh/scopeKeys";
import {ownFields} from "./integrationKeys";
import {accountTitleOf, exchangeAccounts} from "./ccxt/exchangeAccounts";

/** Why it didn't go on: the keys were turned down; nothing came back; it is there, but doesn't let a page in a
 *  browser read its answers, or doesn't answer in the country this device is in; the app no longer knows it; it asks for something that can't be given here, or for
 *  more than was saved; what was saved has characters no request can carry, or a secret nothing can be signed with; the keys
 *  are limited to IP addresses, and the proxy's, or this device's, isn't one of them; the key isn't an account's (Gemini); its library didn't load, or is
 *  no longer on the site, which has a newer version of the app; the time here
 *  is too far from its own; of OKX's two accounts, the sub-account or the trading one isn't given; it answers only once a
 *  minute, and was asked already; one of its accounts isn't given to these keys, or couldn't be read, while the rest is;
 *  our proxy, which asks it, failed, is too busy, or passes on no keys from here for a
 *  while, after too many wrong ones; or it failed in some other way. */
export type Refusal = 'rejected' | 'no-answer' | 'closed' | 'country' | 'gone' | 'unsupported' | 'missing' | 'letters' | 'unsigned' | 'not-a-key' | 'not-loaded' | 'old-version'
    | 'our-address' | 'your-address' | 'account-key'
    | 'clock' | 'no-sub' | 'only-sub' | 'no-account' | 'account-failed' | 'wait'
    | 'proxy-failed' | 'proxy-busy' | 'proxy-stopped' | 'failed';

/** `take`: put its balances on the dashboard. Called only if it is still waited for (see useIntegrationSwitches),
 *  so an answer for an integration switched off, locked or given other keys meanwhile changes nothing. */
export type ConnectAnswer = { take: () => void } | { refused: Refusal };

/** how long it is waited for */
export const CONNECT_TIMEOUT_MS = 30_000;

/** A failure as the refresh of balances tells them apart: one that won't pass by itself is about the keys. */
export const refusalOf = (kind: FailKind): Refusal => (kind === 'retry' ? 'no-answer' : 'rejected');

export const goneText = (title: string): string => `${title} is no longer supported here.`;

/** "Earn", "Earn and Futures", "Earn, Futures and Margin" */
const listed = (names: string[]): string => (names.length < 2 ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What is said of it, in the list and over the keys. `accounts`: those not given, or not read, by their titles. */
export function refusalText(refusal: Refusal, title: string, what: 'keys' | 'token', accounts: string | string[] = []): string {
    const names = (Array.isArray(accounts) ? accounts : [accounts]).filter(Boolean);
    const several = names.length > 1;
    const account = names.length ? `${listed(names)} account${several ? 's' : ''}` : 'other account';
    switch (refusal) {
        case 'rejected': return what === 'token' ? `${title} didn’t accept the token. Check it and try again.`
            : `${title} didn’t accept the keys. Check them and their permissions.`;
        case 'no-answer': return `No answer from ${title}. Try again in a while.`;
        case 'closed': return `${title} doesn’t seem to allow connecting from a browser.`;
        case 'country': return `${title} doesn’t answer in the country this device is in.`;
        case 'gone': return goneText(title);
        case 'unsupported': return `${title} can’t be connected here yet.`;
        case 'missing': return `${title} asks for more than is saved. Open it and fill in what is missing.`;
        case 'letters': return what === 'token' ? `The token has characters ${title} can’t take. Copy it again, or type it in English letters.`
            : `The keys have characters ${title} can’t take. Copy them again, or type them in English letters.`;
        case 'unsigned': return `This doesn’t look like ${title}’s API secret. Copy it again, all of it.`;
        case 'not-a-key': return `This doesn’t look like a private key for ${title}. Copy it again, all of it, with its BEGIN and END lines.`;
        case 'our-address': return `These keys are limited to IP addresses, and our proxy’s isn’t one of them. Make ${title} keys without that limit.`;
        case 'account-key': return `This doesn’t look like ${title}’s account API key (it starts with account-). Master keys can’t be used here.`;
        case 'your-address': return `These keys are limited to IP addresses, and yours isn’t one of them. Check the list on ${title}.`;
        case 'not-loaded': return `Couldn’t load what reads ${title}. Check your connection.`;
        case 'old-version': return `${title} needs the app’s new version.`;
        case 'clock': return `${title} turned down the time of this device. Check its clock.`;
        case 'no-sub': return `${title} didn’t give the sub-account’s balances. Check its name and the keys’ permissions.`;
        case 'only-sub': return `These keys open only ${title}’s sub-account, not the trading account.`;
        case 'no-account': return `${title} didn’t give the balances of its ${account}. Check the keys’ permissions.`;
        case 'account-failed': return `Couldn’t read the ${account} of ${title}, so ${several ? 'their' : 'its'} balances may be missing or out of date.`;
        case 'wait': return `${title} answers once a minute. Try again in a minute.`;
        case 'proxy-failed': return `Our proxy couldn’t get an answer from ${title}. Try again in a while.`;
        case 'proxy-busy': return `Our proxy has too many requests now. Try ${title} again in a minute.`;
        case 'proxy-stopped': return `Too many wrong keys for ${title} came from your network. Try again in 20 minutes.`;
        default: return `Couldn’t connect ${title}. Check the ${what} and try again.`;
    }
}

export const incompleteText = (what: 'keys' | 'token'): string =>
    (what === 'token' ? 'No token is saved' : 'The saved keys aren’t complete');

/** Of one of an exchange's accounts, while the rest is read. */
const ABOUT_AN_ACCOUNT: (Refusal | undefined)[] = ['no-account', 'account-failed'];

/** How an integration that is on is doing, as Settings say it: "Connected" only while its balances really come.
 *  `failed`: the user has to know, or can put it right; `why`: the reason, where it is known. `accounts`: what is said
 *  of one of its accounts too (the integration's own form says it; the list of them doesn't). */
export function onState(status: RefreshStatus, name: string, title: string, what: 'keys' | 'token', accounts = true):
    { state: string, note: string, failed?: boolean, why?: Refusal } {
    const source = ownFields(name) ? name : ccxtScope(name);
    const errors = errorsUnder(status, source).filter((e) => accounts || !ABOUT_AN_ACCOUNT.includes(e.why));
    const said = errors.find((e) => e.kind === 'fatal') ?? errors.find((e) => e.why);
    // (one that is retried quietly reads as loading, see ScopeError.quiet)
    const retried = (e: { kind: FailKind, quiet?: boolean }) => e.kind === 'retry' && !e.quiet;
    const RETRIED = {state: 'On', note: 'Couldn’t update all balances. Trying again…'};
    // (every account, as the exchange calls it and in its order)
    const order = exchangeAccounts(name).map((a) => a.title);
    const place = (t: string) => (order.includes(t) ? order.indexOf(t) : order.length);
    if (said && ABOUT_AN_ACCOUNT.includes(said.why)) {
        // (its own balances not coming is more than one of its accounts)
        if (errors.some((e) => e.key === source && retried(e))) return RETRIED;
        // (those not given, then those not read)
        const note = ABOUT_AN_ACCOUNT
            .map((why) => errors.filter((e) => e.why === why).map((e) => accountTitleOf(e.key)).sort((x, y) => place(x) - place(y)))
            .flatMap((names, i) => (names.length ? [refusalText(ABOUT_AN_ACCOUNT[i] as Refusal, title, what, names)] : []));
        return {state: 'On', note: note.join(' '), failed: true, why: said.why};
    }
    if (said) return {state: 'On', note: refusalText(said.why ?? 'rejected', title, what, accountTitleOf(said.key)), failed: true, why: said.why};
    const again = errors.filter(retried);
    if (!again.length) return {state: lastSuccessUnder(status, source) ? 'Connected' : 'On', note: 'Balances update automatically'};
    // (of an exchange read through ccxt, its accounts beside its own balances, which do come: by their titles)
    if (source === ccxtScope(name) && !again.some((e) => e.key === source)) {
        const names = [...new Set(again.map((e) => accountTitleOf(e.key)))].sort((x, y) => place(x) - place(y));
        return {state: 'On', note: `Couldn’t read the ${listed(names)} account${names.length > 1 ? 's' : ''} of ${title}. Trying again…`};
    }
    return RETRIED;
}
