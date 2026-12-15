// integrations/ccxt/accountProbe.ts — on the dev site only: what an exchange's answers about its accounts look like,
// to read an account we have no keys of our own for. Asked with the keys saved in the open wallet, only what reads
// (a list fixed here: nothing that moves, invests or closes), and shown without an amount, an id or a name: a number is
// told only as above, below or at zero, a code as it is (USDT), one word as it is (active), the rest as "s" (a name too).

/** What is asked of each exchange: ccxt's method, and what it is asked with. */
export const PROBES: Record<string, [method: string, params?: object][]> = {
    whitebit: [
        ['v4PrivatePostMainAccountBalance'],
        ['v4PrivatePostTradeAccountBalance'],
        ['v4PrivatePostCollateralAccountBalance'],
        ['v4PrivatePostCollateralAccountBalanceSummary'],
        ['v4PrivatePostCollateralAccountSummary'],
        ['v4PrivatePostCollateralAccountPositionsOpen'],
        ['v4PrivatePostMainAccountSmartInvestments'],
        ['v4PrivatePostMainAccountSmartFlexInvestments'],
        ['v4PrivatePostSubAccountList'],
    ],
};

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const CODE = /^[A-Z0-9]{1,12}$/;
const WORD = /^[a-z][a-z_-]{0,23}$/i;
const ITEMS = 3;
const DEPTH = 8;

const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '0');

/** `value` without what is the user's own: see the head of the file. */
export function shapeOf(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined || typeof value === 'boolean') return value;
    if (typeof value === 'number') return sign(value);
    if (typeof value === 'string') {
        if (NUMBER.test(value.trim())) return sign(Number(value));
        if (CODE.test(value) && !/^\d+$/.test(value)) return value;
        return WORD.test(value) ? value : 's';
    }
    if (depth >= DEPTH) return '…';
    if (Array.isArray(value)) {
        const shown = value.slice(0, ITEMS).map((v) => shapeOf(v, depth + 1));
        return value.length > ITEMS ? [...shown, `…${value.length} in all`] : shown;
    }
    if (typeof value === 'object') {
        // (a key that is a number or an id is said as such: an asset's code stays)
        return Object.fromEntries(Object.entries(value as object).map(([k, v]) =>
            [(CODE.test(k) && !/^\d+$/.test(k)) || WORD.test(k) ? k : 'k', shapeOf(v, depth + 1)]));
    }
    return typeof value;
}

/** An error, as much as says what it was: its kind, and its words without numbers (an id, a time). */
export function errorShape(e: unknown): { error: string, said: string } {
    const said = e instanceof Error ? e.message : String(e);
    // (ccxt names its own: in a built page a class's name is a letter)
    const kind = e instanceof Error ? (e.name && e.name !== 'Error' ? e.name : e.constructor.name) : typeof e;
    return {error: kind, said: said.replace(/\d{3,}/g, '#').slice(0, 300)};
}

/** Each probe of `exchange` asked of `instance`, its answer's shape or its error's. */
export async function probe(exchange: string, instance: Record<string, unknown>): Promise<Record<string, unknown>> {
    const found: Record<string, unknown> = {};
    for (const [method, params] of PROBES[exchange] ?? []) {
        const ask = instance[method];
        if (typeof ask !== 'function') {
            found[method] = {error: 'no such method in ccxt'};
            continue;
        }
        try {
            found[method] = shapeOf(await ask.call(instance, params ?? {}));
        } catch (e) {
            found[method] = errorShape(e);
        }
    }
    return found;
}

/** The dev site and this computer: not the app's own address. */
export const onDevSite = (host = globalThis.location?.hostname): boolean =>
    host === 'dev.cold-wallet.app' || host === 'localhost' || host === '127.0.0.1';
