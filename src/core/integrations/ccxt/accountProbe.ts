// integrations/ccxt/accountProbe.ts — on the dev site only: what an exchange's answers about its accounts look like,
// to read an account we have no keys of our own for. Asked with the keys saved in the open wallet, only what reads
// (a list fixed here: nothing that moves, invests or closes), and shown without an amount, an id or a name: a number is
// told only as above, below or at zero, an asset's code as it is (USDT, under "asset" and the like, or as a key), one
// word as it is (active), the rest as "s" (a name and an id too).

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

/** Where a value is an asset's code or a market's, and so is said as it is (elsewhere a code may be an id or a name). */
const CODE_KEY = /^(asset|ticker|currency|ccy|coin|symbol|market)s?$/i;
const MARKET = /^[A-Z0-9]{1,12}([_/-][A-Z0-9]{1,12})?$/;

/** `value` without what is the user's own: see the head of the file. `key`: what it is under. */
export function shapeOf(value: unknown, depth = 0, key = ''): unknown {
    if (value === null || value === undefined || typeof value === 'boolean') return value;
    if (typeof value === 'number') return sign(value);
    if (typeof value === 'string') {
        if (NUMBER.test(value.trim())) return sign(Number(value));
        if (CODE_KEY.test(key) && MARKET.test(value) && !/^\d+$/.test(value)) return value;
        // (a word in lower case is a state or a kind; one in capitals may be a name: SAVINGS)
        return WORD.test(value) && value === value.toLowerCase() ? value : 's';
    }
    if (depth >= DEPTH) return '…';
    if (Array.isArray(value)) {
        const shown = value.slice(0, ITEMS).map((v) => shapeOf(v, depth + 1, key));
        return value.length > ITEMS ? [...shown, `…${value.length} in all`] : shown;
    }
    if (typeof value === 'object') {
        // (a key that is a number or an id is said as such: an asset's code stays)
        return Object.fromEntries(Object.entries(value as object).map(([k, v]) =>
            [(CODE.test(k) && !/^\d+$/.test(k)) || WORD.test(k) ? k : 'k', shapeOf(v, depth + 1, k)]));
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
