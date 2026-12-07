// serverTime — what time it is by a server, for the app's clock (core/utils/appClock): this site first
// (its Date header, which a page may read only from its own site), then the public time of the exchanges
// whose prices the app loads anyway.
import type {ServerTime} from "../core/utils/appClock";

const TIMEOUT = 10_000;
/** an answer that took longer than this says too little about when it was given */
const MAX_TRIP = 5_000;
/** an answer from before this is broken, not the time */
const NOT_BEFORE = Date.UTC(2026, 0, 1);

async function askOne(url: string, method: 'HEAD' | 'GET', read: (res: Response) => Promise<number> | number): Promise<ServerTime | null> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT);
    try {
        const sent = Date.now();
        const res = await fetch(url, {method, cache: 'no-store', signal: abort.signal});
        if (!res.ok) return null;
        const server = await read(res);
        const got = Date.now();
        if (!Number.isFinite(server) || server < NOT_BEFORE || got - sent > MAX_TRIP) return null;
        // (the answer was given about halfway through the trip)
        return {server, local: (sent + got) / 2};
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** This site's Date header: when its CDN kept the file, and Age, how long it has kept it since. Both are in
 *  whole seconds. */
const fromSite = () => askOne(new URL('manifest.json', document.baseURI).href, 'HEAD', (res) => {
    const date = Date.parse(res.headers.get('date') ?? '');
    const age = Number(res.headers.get('age') ?? 0) || 0;
    return date + age * 1000 + 500;
});

const fromOkx = () => askOne('https://www.okx.com/api/v5/public/time', 'GET',
    async (res) => Number((await res.json())?.data?.[0]?.ts));

const fromBinance = () => askOne('https://api.binance.com/api/v3/time', 'GET',
    async (res) => Number((await res.json())?.serverTime));

export default async function serverTime(): Promise<ServerTime | null> {
    return await fromSite() ?? await fromOkx() ?? await fromBinance();
}
