// historyStore — the wallet's balance history on this device: packed, then encrypted with the wallet's
// history key (UserData.historyKey, kept inside its encrypted data and in its backups). A record holds one
// UTC month, so a new point costs reading and saving a month, however long the history is.
//
// A history stays when another wallet takes this one's place on the device (a PIN forgotten, the wallet
// restored from its backup later): without its key nothing can be read from it. Only the last few are kept.
import type {HistoryStore} from "../../core/domain/HistoryStore";
import {
    BalanceHistory, emptyHistory, HistoryBalance, HistoryPoint, NewerHistoryError,
    packHistory, thin, thinningDue, unpackHistory, withPoint,
} from "../../core/history/balanceHistory";
import {browserHistoryDb, HistoryDb, HistoryRecord} from "./historyDb";

const IV_BYTES = 12;
/** histories kept on one device: this wallet's and those of the wallets that were here before it */
export const WALLETS_KEPT = 4;
/** another tab can save in between this many times in a row before a point is given up */
const TRIES = 5;

const text = (s: string) => new TextEncoder().encode(s);

interface Keys {
    /** what the wallet's records are found by */
    wallet: string;
    key: CryptoKey;
}

async function keysFrom(historyKey: string): Promise<Keys> {
    const raw = Uint8Array.from(atob(historyKey), (c) => c.charCodeAt(0));
    const secret = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits', 'deriveKey']);
    raw.fill(0);
    const hkdf = (info: string) => ({name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: text(info)});
    const tag = new Uint8Array(await crypto.subtle.deriveBits(hkdf('cold-wallet history name'), secret, 128));
    return {
        wallet: [...tag].map((b) => b.toString(16).padStart(2, '0')).join(''),
        key: await crypto.subtle.deriveKey(hkdf('cold-wallet history data'), secret,
            {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']),
    };
}

// the month is bound to the record: one can't be put in another's place
const aad = (month: string) => text(`cold-wallet history|${month}`);

async function seal({key}: Keys, month: string, history: BalanceHistory, now: number): Promise<HistoryRecord> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const sealed = new Uint8Array(await crypto.subtle.encrypt(
        {name: 'AES-GCM', iv, additionalData: aad(month)}, key, packHistory(history) as Uint8Array<ArrayBuffer>));
    const data = new Uint8Array(IV_BYTES + sealed.length);
    data.set(iv);
    data.set(sealed, IV_BYTES);
    return {rev: [...crypto.getRandomValues(new Uint8Array(8))].join('.'), thinnedAt: now, data};
}

/** Null: damaged, nothing can be read from it. Throws when a newer version saved it. */
async function open({key}: Keys, month: string, record: HistoryRecord): Promise<BalanceHistory | null> {
    try {
        const data = record.data as Uint8Array<ArrayBuffer>;
        const packed = await crypto.subtle.decrypt(
            {name: 'AES-GCM', iv: data.subarray(0, IV_BYTES), additionalData: aad(month)}, key, data.subarray(IV_BYTES));
        return unpackHistory(new Uint8Array(packed));
    } catch (e) {
        if (e instanceof NewerHistoryError) throw e;
        console.warn(`history: ${month} could not be read`, e);
        return null;
    }
}

const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);
const monthStart = (month: string) => Date.parse(`${month}-01T00:00:00Z`);
const monthEnd = (month: string) => {
    const start = new Date(monthStart(month));
    return Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
};

export function createHistoryStore(db: HistoryDb = browserHistoryDb()): HistoryStore {
    /** the day (UTC) the older months were last looked through, for each wallet */
    const tidied = new Map<string, number>();
    /** the wallets whose save has dropped the others' histories since the page opened */
    const dropped = new Set<string>();

    /** The histories of the wallets that haven't been here for longest. */
    async function dropOthers(keys: Keys) {
        dropped.add(keys.wallet);
        const others = (await db.wallets()).filter(([wallet]) => wallet !== keys.wallet).sort(([, a], [, b]) => b - a);
        for (const [wallet] of others.slice(WALLETS_KEPT - 1)) await db.drop(wallet);
    }

    /** The older months, where points came of an age to be kept further apart; and the wallets that
     *  haven't been here for longest. */
    async function tidy(keys: Keys, now: number) {
        for (const [month, record] of await db.readAll(keys.wallet)) {
            if (!thinningDue(monthStart(month), monthEnd(month), record.thinnedAt, now)) continue;
            const history = await open(keys, month, record);
            if (!history) continue;
            const points = thin(history.points, now);
            // (another tab saved it meanwhile: it is looked at again tomorrow)
            await db.replace(keys.wallet, month, points.length === history.points.length
                ? {...record, thinnedAt: now}
                : await seal(keys, month, {...history, points}, now), record.rev, now);
        }
        await dropOthers(keys);
    }

    return {
        async add(historyKey: string, point: HistoryPoint, balances: Map<string, HistoryBalance>) {
            const sure = !point.unsure;
            const keys = await keysFrom(historyKey);
            const month = monthOf(point.at);
            for (let tries = 1; ; tries++) {
                const record = await db.read(keys.wallet, month);
                const before = (record && await open(keys, month, record)) ?? emptyHistory();
                const history = withPoint(before, point, balances);
                if (history === before) break; // these minutes have a better point already (see withPoint)
                // By the device's time nothing is thinned: the month is thinned again by a server's (its
                // points then go before this one, see withPoint).
                const points = sure ? thin(history.points, point.at) : history.points;
                const next = await seal(keys, month, {...history, points}, sure ? point.at : 0);
                if (await db.replace(keys.wallet, month, next, record?.rev, sure ? point.at : undefined)) break;
                if (tries === TRIES) throw new Error('history: another tab keeps saving it');
            }
            if (!sure) {
                if (!dropped.has(keys.wallet)) await dropOthers(keys).catch((e) => console.warn('history: could not tidy up', e));
                return;
            }
            const day = Math.floor(point.at / 86_400_000);
            if (tidied.get(keys.wallet) === day) return;
            tidied.set(keys.wallet, day);
            await tidy(keys, point.at).catch((e) => console.warn('history: could not tidy up', e));
        },

        async remove(historyKey: string, at: number) {
            const keys = await keysFrom(historyKey);
            const month = monthOf(at);
            for (let tries = 1; ; tries++) {
                const record = await db.read(keys.wallet, month);
                const before = record && await open(keys, month, record);
                if (!record || !before || !before.points.some((p) => p.at === at)) return;
                const history = {...before, points: before.points.filter((p) => p.at !== at)};
                if (await db.replace(keys.wallet, month, await seal(keys, month, history, record.thinnedAt), record.rev)) return;
                if (tries === TRIES) throw new Error('history: another tab keeps saving it');
            }
        },

        async read(historyKey: string): Promise<BalanceHistory> {
            const keys = await keysFrom(historyKey);
            const all = emptyHistory();
            for (const [month, record] of await db.readAll(keys.wallet)) {
                const history = await open(keys, month, record);
                history?.balances.forEach((b, id) => all.balances.set(id, b));
                if (history) all.points = all.points.concat(history.points);
            }
            return all;
        },
    };
}

const historyStore = createHistoryStore();
export default historyStore;
