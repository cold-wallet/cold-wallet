// proxy/handler.ts — passes the app's requests on to exchanges that answer anyone but a page in a browser.
//
// The app sends one POST: what to ask an exchange ({url, method, headers, body}), already signed on the user's
// device; the secret never comes here. The exchange's answer goes back as it is, with its status in a header of its
// own: any other status is the proxy's, and says nothing of the exchange. So keys are in no address, a signed
// address is passed on letter for letter, and a browser asks once, not at every request, whether it may send it.
//
// Nothing is logged or kept, apart from what is in memory for minutes: how often an address asks, and
// fingerprints of keys Kraken doesn't know (see below).
import { createHash } from 'node:crypto';
import { ALLOWED_HOSTS } from './exchanges';

export const STATUS_HEADER = 'x-exchange-status';

export interface ProxyRequest {
  method: string;
  /** the page's address, as the browser says it */
  origin?: string;
  userAgent?: string;
  /** who asks */
  ip: string;
  body: string;
}

export interface ProxyAnswer {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export interface ProxyOptions {
  /** the pages that may ask */
  allowed: (origin: string) => boolean;
  fetch?: typeof fetch;
  now?: () => number;
}

/** less than ccxt waits for an answer (10 s), so that it hears of it */
const TIMEOUT_MS = 9_000;
const MAX_REQUEST = 64 * 1024;
/** the biggest answer is 4.4 MB (14 December 2026) */
const MAX_ANSWER = 16 * 1024 * 1024;

/** An address may send this many at once (an exchange takes up to 22 the first time, several may be on), and so
 *  many more a second after that. */
const BURST = 200;
const PER_SECOND = 3;
/** how many addresses, or keys, are remembered */
const REMEMBERED = 10_000;

/** What is the browser's own, or says who asks: not for the exchange. */
const NOT_PASSED = /^(host|origin|referer|cookie|user-agent|connection|content-length|transfer-encoding|te|trailer|upgrade|expect|keep-alive|accept-encoding|via|forwarded|x-forwarded-.*|x-real-ip|true-client-ip|cf-.*|x-amz.*|proxy-.*|sec-.*)$/i;

const KRAKEN = 'api.kraken.com';
const KRAKEN_UNKNOWN_KEY = 'EAPI:Invalid key';
/** Kraken turns away every key from an address that keeps sending one it doesn't know, for about 20 minutes. Here the
 *  address is everyone's, so such a key isn't passed on again for a while. (Not from the first time: a mistake in
 *  the secret may be answered the same, and the key is right once that is put right.) */
const UNKNOWN_KEY_TRIES = 3;
/** The same of all such keys one address sends. */
const UNKNOWN_KEYS_FROM_ONE = 9;
const UNKNOWN_KEY_MS = 20 * 60_000;

interface Ask { url: URL; href: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string }

/** What is asked for, or null where it makes no sense. */
function read(body: string): Ask | null {
  try {
    const asked = JSON.parse(body);
    const { url, method, headers = {}, body: sent } = asked;
    if (typeof url !== 'string' || (method !== 'GET' && method !== 'POST')) return null;
    if (sent !== undefined && (typeof sent !== 'string' || method === 'GET')) return null;
    if (typeof headers !== 'object' || headers === null) return null;
    const passed = Object.entries(headers).filter(([name]) => !NOT_PASSED.test(name));
    if (passed.some(([, value]) => typeof value !== 'string')) return null;
    new Headers(passed as [string, string][]); // (throws at what no header can be)
    return { url: new URL(url), href: url, method, headers: Object.fromEntries(passed) as Record<string, string>, body: sent };
  } catch {
    return null;
  }
}

const allowedAddress = (url: URL): boolean =>
  url.protocol === 'https:' && !url.port && !url.username && !url.password && ALLOWED_HOSTS.has(url.hostname);

/** Adds to what is remembered, forgetting the oldest. */
function remember<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > REMEMBERED) map.delete(map.keys().next().value as string);
}

/** The whole answer; null: it is too big. */
async function readAnswer(response: Response): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_ANSWER) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}

export function createProxy({ allowed, fetch: ask = fetch, now = Date.now }: ProxyOptions) {
  const askers = new Map<string, { left: number; at: number }>();
  type Seen = { times: number; until: number };
  const unknownKeys = new Map<string, Seen>();
  const sentUnknown = new Map<string, Seen>();
  const stopped = (seen: Seen | undefined, times: number) => !!seen && seen.times >= times && now() < seen.until;
  const again = (seen: Seen | undefined): Seen => ({ times: (seen?.times ?? 0) + 1, until: now() + UNKNOWN_KEY_MS });

  function tooMany(ip: string): boolean {
    const at = now();
    const before = askers.get(ip) ?? { left: BURST, at };
    const left = Math.min(BURST, before.left + ((at - before.at) / 1000) * PER_SECOND);
    remember(askers, ip, { left: left < 1 ? left : left - 1, at });
    return left < 1;
  }

  return async function proxy(request: ProxyRequest): Promise<ProxyAnswer> {
    const { origin } = request;
    const plain = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin' };
    // before anything else: a browser keeps another site from reading the answer, not from sending the request
    if (!origin || !allowed(origin)) return { status: 403, headers: plain, body: Buffer.alloc(0) };
    const headers = { ...plain, 'access-control-allow-origin': origin, 'access-control-expose-headers': STATUS_HEADER };
    const refuse = (status: number, error: string): ProxyAnswer =>
      ({ status, headers: { ...headers, 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ error })) });

    if (request.method === 'OPTIONS') {
      return {
        status: 204,
        headers: {
          ...headers, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type',
          'access-control-max-age': '7200',
        },
        body: Buffer.alloc(0),
      };
    }
    if (request.method !== 'POST') return refuse(405, 'only POST');
    if (tooMany(request.ip)) return refuse(429, 'too many requests');
    if (Buffer.byteLength(request.body) > MAX_REQUEST) return refuse(413, 'too long');
    const asked = read(request.body);
    if (!asked) return refuse(400, 'not a request to an exchange');
    if (!allowedAddress(asked.url)) return refuse(403, 'not an address of these exchanges');

    const answered = (status: number, type: string | null, body: Buffer): ProxyAnswer => ({
      status: 200,
      headers: { ...headers, [STATUS_HEADER]: String(status), 'content-type': type || 'text/plain' },
      body,
    });

    const key = asked.url.hostname === KRAKEN ? new Headers(asked.headers).get('api-key') : null;
    const fingerprint = key && createHash('sha256').update(key).digest('base64');
    const unknown = fingerprint ? unknownKeys.get(fingerprint) : undefined;
    if (stopped(unknown, UNKNOWN_KEY_TRIES)) {
      return answered(200, 'application/json', Buffer.from(JSON.stringify({ error: [KRAKEN_UNKNOWN_KEY] })));
    }
    const fromHere = sentUnknown.get(request.ip);
    if (fingerprint && stopped(fromHere, UNKNOWN_KEYS_FROM_ONE)) return refuse(429, 'too many unknown keys');

    try {
      const response = await ask(asked.href, {
        method: asked.method,
        headers: { ...asked.headers, ...(request.userAgent ? { 'user-agent': request.userAgent } : {}) },
        body: asked.body,
        // (it may lead anywhere, and ccxt takes the page it leads to for an answer)
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        return refuse(502, 'the exchange has moved');
      }
      const body = await readAnswer(response);
      if (!body) return refuse(502, 'the answer is too long');
      if (fingerprint) {
        if (body.includes(KRAKEN_UNKNOWN_KEY)) {
          remember(unknownKeys, fingerprint, again(unknown));
          // (counted afresh once it has sent none for a while)
          remember(sentUnknown, request.ip, again(fromHere && now() < fromHere.until ? fromHere : undefined));
        } else if (response.ok && !body.includes('"EGeneral:')) unknownKeys.delete(fingerprint);
      }
      return answered(response.status, response.headers.get('content-type'), body);
    } catch {
      // (not what it was: a message may hold the address, and with it a key)
      return refuse(502, 'no answer from the exchange');
    }
  };
}

export type Proxy = ReturnType<typeof createProxy>;
