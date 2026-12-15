// scripts/currencySigns.ts — asks every exchange the app offers (through ccxt, without keys) what it tells of currencies
// with a fiat's code, and what they cost there, and writes it to src/core/integrations/ccxt/currencySigns.fixture.json,
// which the rule that tells money from coins (exchangeAssetType) is tested with. Prints what is new or is told apart in
// another way than before: look at those, each may be a coin taken for money or the other way round.
//
// To be run with a new ccxt (see CHECKED_WITH in proxy/exchanges.ts):
//   EXCHANGE_PROXY=<the proxy's address> npm run currency-signs
// (some exchanges answer no home address: they are asked through the proxy then. Without it they stay as they were)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import ccxt from 'ccxt';
import { PROXY_HOSTS } from '../proxy/exchanges';
import { AssetType } from '../src/core/domain/AssetDTO';
import { type CurrencySigns, exchangeAssetType, isUnclearCode } from '../src/core/domain/currencyKind';
import { currencySigns } from '../src/core/integrations/ccxt/currencySigns';
import { DIRECT } from '../src/core/integrations/ccxt/exchangeProxy';
import iso from '../src/resources/currencies-iso-4217.json';

/** An exchange, a code, what it tells of it, what it was taken for, and its price there by the fiat's rate (1: it costs as
 *  much as the money), where it has one. */
export type Row = [exchange: string, code: string, signs: CurrencySigns, is: 'money' | 'coin', price?: number];

const FILE = 'src/core/integrations/ccxt/currencySigns.fixture.json';
const ORIGIN = 'https://dev.cold-wallet.app';

async function throughProxy(url: string, init: RequestInit = {}): Promise<Response> {
  const answer = await fetch(process.env.EXCHANGE_PROXY as string, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({
      url,
      method: init.method ?? 'GET',
      headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([name, value]) => [name, String(value)])),
      body: init.body ?? undefined,
    }),
  });
  return new Response(await answer.text(), {
    status: Number(answer.headers.get('x-exchange-status')) || 502,
    headers: { 'content-type': answer.headers.get('content-type') ?? '' },
  });
}

async function loaded(name: string): Promise<any> {
  for (const proxied of process.env.EXCHANGE_PROXY && name in PROXY_HOSTS ? [false, true] : [false]) {
    const exchange = new (ccxt as any)[name]({ timeout: 30_000 });
    if (proxied) exchange.fetchImplementation = throughProxy;
    try {
      await exchange.loadMarkets();
      return exchange;
    } catch (e) {
      console.warn(`${name}${proxied ? ' through the proxy' : ''}: ${(e as Error).constructor.name}`);
    }
  }
  return null;
}

/** What 1 of it costs there, in USD. */
async function priceOf(exchange: any, code: string, eur: number): Promise<number | null> {
  const spot: any[] = Object.values(exchange.markets).filter((m: any) => m.spot);
  const market =
    spot.find((m) => m.base === code && ['USDT', 'USD', 'USDC', 'EUR'].includes(m.quote)) ??
    spot.find((m) => m.quote === code && ['USDT', 'USDC'].includes(m.base));
  if (!market) return null;
  try {
    const { last, close } = await exchange.fetchTicker(market.symbol);
    const price = last ?? close;
    return !price ? null : market.quote === code ? 1 / price : price * (market.quote === 'EUR' ? eur : 1);
  } catch {
    return null;
  }
}

const told = (signs: CurrencySigns): CurrencySigns =>
  Object.fromEntries(Object.entries(signs).filter(([, value]) => value && (!Array.isArray(value) || value.length)));

const { rates } = (await (await fetch('https://open.er-api.com/v6/latest/USD')).json()) as { rates: Record<string, number> };
const before: Row[] = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : [];
const rows: Row[] = [];
await Promise.all(
  [...new Set([...Object.keys(PROXY_HOSTS), ...DIRECT])].map(async (name) => {
    const exchange = await loaded(name);
    if (!exchange) {
      rows.push(...before.filter(([was]) => was === name));
      return;
    }
    for (const code of Object.keys(iso).filter((c) => isUnclearCode(c) && exchange.currencies[c])) {
      const signs = told(currencySigns(exchange, code));
      // (one the exchange itself says is money needs no checking)
      if (signs.money && !signs.guessed) continue;
      const price = rates[code] ? await priceOf(exchange, code, 1 / rates.EUR) : null;
      const is = exchangeAssetType(code, signs) === AssetType.fiat ? 'money' : 'coin';
      rows.push([name, code, signs, is, ...((price ? [Number((price * rates[code]).toPrecision(3))] : []) as [number?])]);
    }
  }),
);
rows.sort((a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1));
writeFileSync(FILE, `[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n`);

const was = new Map(before.map((row) => [`${row[0]} ${row[1]}`, row]));
rows
  .filter(([name, code, , is]) => was.get(`${name} ${code}`)?.[3] !== is)
  .forEach((row) => console.log(was.has(`${row[0]} ${row[1]}`) ? 'other than before:' : 'new:', JSON.stringify(row)));
console.log(`${rows.length} currencies of ${new Set(rows.map(([name]) => name)).size} exchanges`);
process.exit(0);
