// services/backupData.ts — the wallet's data as a backup token holds it (before it is encrypted): without
// the fields that can be filled in again, and compressed. Nothing the user stored is left out.
import { deflateSync, Inflate } from 'fflate';

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);

// What a backup leaves out is part of its format: these lists never change, whatever new wallets start
// with later. (A field not listed is simply kept in the backup.)
/** What an asset says when it doesn't come from an integration (as AssetDTO makes it). */
const ASSET_DEFAULTS: Fields = {
    isBinanceAsset: false, isMonobankAsset: false, isOkxAsset: false, isCcxtAsset: false,
    ccxtExchangeName: null, isMetaMaskAsset: false,
};
/** The settings of an integration that was never set up. */
const SETTINGS_DEFAULTS: Fields = {
    monobankIntegrationEnabled: false, monobankIntegrationToken: null,
    binanceIntegrationEnabled: false, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
    okxIntegrationEnabled: false, okxIntegrationApiKey: null, okxIntegrationApiSecret: null,
    okxIntegrationPassPhrase: null, okxIntegrationSubAccountName: null,
};

const without = (fields: Fields, defaults: Fields): Fields =>
    Object.fromEntries(Object.entries(fields).filter(([k, v]) => !(k in defaults) || v !== defaults[k]));

/** The asset's full name, as AssetDTO works it out (part of the format too). */
function fullName(a: Fields): string | undefined {
    const { name, currency } = a;
    if (typeof name !== 'string' || typeof currency !== 'string') return undefined;
    return name.toUpperCase().indexOf(currency.toUpperCase()) === 0 ? name : `${currency} ${name}`;
}

function leanAsset(a: unknown): unknown {
    if (!isObject(a)) return a;
    const lean = without(a, ASSET_DEFAULTS);
    if (lean.normalizedName === fullName(a)) delete lean.normalizedName;
    return lean;
}

function fullAsset(a: unknown): unknown {
    if (!isObject(a)) return a;
    const name = fullName(a);
    return { ...ASSET_DEFAULTS, ...(name === undefined ? {} : { normalizedName: name }), ...a };
}

function leanData(data: unknown): unknown {
    if (!isObject(data)) return data;
    const lean: Fields = { ...data };
    // this device's own: a restored wallet gets a new one (see useUserDataService)
    delete lean.cacheKey;
    if (isObject(data.settings)) lean.settings = without(data.settings, SETTINGS_DEFAULTS);
    if (Array.isArray(data.assets)) lean.assets = data.assets.map(leanAsset);
    return lean;
}

/** `data` with the fields a backup leaves out filled in, and without the cache key: what reading a
 *  backup of it gives. */
export function fullData(data: unknown): unknown {
    if (!isObject(data)) return data;
    const full: Fields = { ...data };
    delete full.cacheKey;
    if (isObject(data.settings)) full.settings = { ...SETTINGS_DEFAULTS, ...data.settings };
    if (Array.isArray(data.assets)) full.assets = data.assets.map(fullAsset);
    return full;
}

/** More than any wallet takes: a token made to unpack into gigabytes is refused. */
export const MAX_DATA_BYTES = 32 * 1024 * 1024;
/** unpacked this much at a time, so that such a token is noticed early */
const STEP = 16 * 1024;

export function packData(data: unknown): Uint8Array {
    return deflateSync(new TextEncoder().encode(JSON.stringify(leanData(data))), { level: 9 });
}

/** Throws when `bytes` aren't what packData makes. */
export function unpackData(bytes: Uint8Array): unknown {
    const parts: Uint8Array[] = [];
    let size = 0, ended = false;
    const inflate = new Inflate((chunk, final) => {
        size += chunk.length;
        if (size > MAX_DATA_BYTES) throw new Error('backup: too much data');
        parts.push(chunk);
        ended = final;
    });
    for (let at = 0; at < bytes.length; at += STEP) {
        inflate.push(bytes.subarray(at, at + STEP), at + STEP >= bytes.length);
    }
    if (!ended) throw new Error('backup: incomplete data');
    const all = new Uint8Array(size);
    parts.reduce((at, part) => { all.set(part, at); return at + part.length; }, 0);
    return fullData(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(all)));
}
