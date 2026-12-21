// integrations/integrationKeys.ts — the keys each integration reads balances with: what they are, and where the
// wallet keeps them. One place for all of them: Binance, OKX and Monobank have settings of their own, every
// other exchange (by its ccxt id) an entry in `integrations`.
//
// Keys and "on" are two things. Keys are saved as they are typed, while the integration is off, without asking
// anyone; it is switched on afterwards (see useIntegrationSwitches), and while it is on they don't change.
import UserData, {UserSettings, withSettings} from "../domain/UserData";
import {ccxtName} from "./ccxt/ccxtNames";
import {exchangeTitle} from "./ccxt/exchangeNames";
import {signsWithOwnKey} from "./ccxt/signingKey";

export type KeyId = 'key' | 'secret' | 'pass' | 'sub' | 'token' | 'uid';
export type Keys = Partial<Record<KeyId, string>>;

export interface KeyField {
    id: KeyId;
    label: string;
    /** hidden until the wallet's PIN (or passkey) is given */
    secret: boolean;
    /** it can be left empty */
    optional?: boolean;
    /** taken exactly as typed: the user chose it, and it may hold spaces at its ends */
    verbatim?: boolean;
}

const field = (id: KeyId, label: string, more: Partial<KeyField> = {}): KeyField => ({id, label, secret: true, ...more});

/** Where Binance, OKX and Monobank have theirs. */
const OWN: Record<string, { on: keyof UserSettings; at: Keys; fields: KeyField[] }> = {
    binance: {
        on: 'binanceIntegrationEnabled',
        at: {key: 'binanceIntegrationApiKey', secret: 'binanceIntegrationApiSecret'},
        fields: [field('key', 'Binance API key'), field('secret', 'Binance API secret')],
    },
    okx: {
        on: 'okxIntegrationEnabled',
        at: {
            key: 'okxIntegrationApiKey', secret: 'okxIntegrationApiSecret', pass: 'okxIntegrationPassPhrase',
            sub: 'okxIntegrationSubAccountName',
        },
        fields: [
            field('key', 'OKX API key'), field('secret', 'OKX API secret'),
            field('pass', 'OKX API pass-phrase', {verbatim: true}),
            field('sub', 'OKX API sub-account name', {secret: false, optional: true}),
        ],
    },
    monobank: {
        on: 'monobankIntegrationEnabled',
        at: {token: 'monobankIntegrationToken'},
        fields: [field('token', 'Monobank API token')],
    },
};
const own = (name: string) => (Object.prototype.hasOwnProperty.call(OWN, name) ? OWN[name] : undefined);
const entry = (settings: UserSettings, name: string) => {
    const all = settings.integrations || {};
    return Object.prototype.hasOwnProperty.call(all, name) ? all[name] : undefined;
};

/** What a ccxt exchange asks for (its `requiredCredentials`) → our field, in the order they are asked. Those not here
 *  (a wallet's private key, a login…) can't be given: see ccxtFields. */
const CCXT_FIELD: Record<string, { id: KeyId; what: string; verbatim?: boolean; shown?: boolean }> = {
    // (Coinmate's: the account's number, on its API page with the keys; it isn't a secret)
    uid: {id: 'uid', what: 'client ID', shown: true},
    apiKey: {id: 'key', what: 'API key'},
    secret: {id: 'secret', what: 'API secret'},
    password: {id: 'pass', what: 'API pass-phrase', verbatim: true},
};

/** The fields of a ccxt exchange that asks for `required`; null: it asks for something that can't be given here.
 *  While that isn't known (its library is still loading), what nearly all of them ask for. A private key the user
 *  makes to sign with (see signsWithOwnKey) stands where a secret does, and comes first: it is made before the
 *  exchange gives the API key. */
export function ccxtFields(name: string, asks?: string[]): KeyField[] | null {
    const signsWithOwn = signsWithOwnKey(ccxtName(name));
    const required = asks ?? (signsWithOwn ? ['apiKey', 'privateKey'] : ['apiKey', 'secret']);
    const ownKey = signsWithOwn && required.includes('privateKey') && !required.includes('secret');
    const asked = ownKey ? required.filter((r) => r !== 'privateKey') : required;
    if (!required.length || asked.some((r) => !CCXT_FIELD[r])) return null;
    const fields = Object.keys(CCXT_FIELD).filter((r) => asked.includes(r)).map((r) => {
        const {id, what, verbatim, shown} = CCXT_FIELD[r];
        return field(id, `${exchangeTitle(name)} ${what}`, {...(verbatim ? {verbatim} : {}), ...(shown ? {secret: false} : {})});
    });
    return ownKey ? [field('secret', `${exchangeTitle(name)} private key`), ...fields] : fields;
}

/** The fields of an integration with settings of its own; undefined: a ccxt exchange (see ccxtFields). */
export const ownFields = (name: string): KeyField[] | undefined => own(name)?.fields;

/** The keys saved ('' for one that isn't). */
export function savedKeys(settings: UserSettings, name: string): Keys {
    const mine = own(name);
    if (mine) {
        return Object.fromEntries(Object.entries(mine.at)
            .map(([id, at]) => [id, (settings[at as keyof UserSettings] as string | null) || '']));
    }
    const saved = entry(settings, name);
    // (the account's id some ask for as well, kept where the "additional setting" is: only where there is one)
    const uid = saved?.additionalSetting;
    return {key: saved?.apiKey || '', secret: saved?.apiSecret || '', pass: saved?.password || '', ...(uid ? {uid} : {})};
}

const same = (a: Keys, b: Keys) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)] as KeyId[])].every((id) => (a[id] || '') === (b[id] || ''));
export const sameKeys = same;

/** Something of it is kept in the wallet: it can be removed. */
export const anythingSaved = (settings: UserSettings, name: string): boolean =>
    (own(name) ? Object.values(savedKeys(settings, name)).some(Boolean) : !!entry(settings, name));

/** The keys saved are enough to ask with, as far as it is known here: one tap switches it on, so the list has a
 *  switch for it. (A ccxt exchange may ask for more; only Settings, with its library loaded, knows that.) */
export function keysSaved(settings: UserSettings, name: string): boolean {
    const keys = savedKeys(settings, name);
    const mine = own(name);
    return mine ? filled(mine.fields, keys) : !!(keys.key || keys.secret);
}

/** Every field that has to be filled in is. */
export const filled = (fields: KeyField[], keys: Keys): boolean => fields.every((f) => f.optional || !!keys[f.id]);

export const isSwitchedOn = (settings: UserSettings, name: string): boolean => {
    const mine = own(name);
    return !!(mine ? settings[mine.on] : entry(settings, name)?.enabled);
};

/** Those that are on, by name: Binance, OKX and Monobank first, then the ccxt exchanges by their ids. */
export const switchedOn = (settings: UserSettings): string[] =>
    [...Object.keys(OWN), ...Object.keys(settings.integrations || {})].filter((name) => isSwitchedOn(settings, name));

/** Whether any of them is on. */
export const anySwitchedOn = (settings: UserSettings): boolean => switchedOn(settings).length > 0;

/** The wallet with these keys saved. Not while it is on: its balances are read with those it was switched on with. */
export function withKeys(userData: UserData, name: string, keys: Keys): UserData {
    const {settings} = userData;
    if (isSwitchedOn(settings, name) || (anythingSaved(settings, name) && same(savedKeys(settings, name), keys))) return userData;
    const mine = own(name);
    if (mine) {
        return withSettings(userData, Object.fromEntries(Object.entries(mine.at)
            .map(([id, at]) => [at, keys[id as KeyId] || null])) as Partial<UserSettings>);
    }
    return withSettings(userData, {
        integrations: {
            ...settings.integrations,
            [name]: {
                enabled: false, apiKey: keys.key || '', apiSecret: keys.secret || '', password: keys.pass || null,
                additionalSetting: keys.uid !== undefined ? keys.uid || null : entry(settings, name)?.additionalSetting ?? null,
            },
        },
    });
}

/** The wallet without its keys; a ccxt exchange leaves the list with them. Not while it is on either. */
export function withoutKeys(userData: UserData, name: string): UserData {
    const {settings} = userData;
    if (isSwitchedOn(settings, name) || !anythingSaved(settings, name)) return userData;
    if (own(name)) return withKeys(userData, name, {});
    const integrations = {...settings.integrations};
    delete integrations[name];
    return withSettings(userData, {integrations});
}

export function withSwitch(userData: UserData, name: string, on: boolean): UserData {
    const mine = own(name);
    if (mine) return withSettings(userData, {[mine.on]: on});
    const {settings} = userData;
    const saved = entry(settings, name);
    if (!saved || !!saved.enabled === on) return userData;
    return withSettings(userData, {integrations: {...settings.integrations, [name]: {...saved, enabled: on}}});
}
