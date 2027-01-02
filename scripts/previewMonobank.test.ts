// @vitest-environment node
import axios from 'axios';
import { preview, type PreviewServer } from 'vite';
import { previewMonobank } from './previewMonobank';

const servers: PreviewServer[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((s) => s.close())); });

/** the project's own preview, of a build of one page; where it answers */
async function start(mode?: string): Promise<string> {
  const server = await preview({ configFile: 'vite.config.mts', logLevel: 'silent', mode, build: { outDir: 'scripts/previewPage' }, preview: { port: 45_170, open: false } });
  servers.push(server);
  return server.resolvedUrls?.local[0].replace(/\/$/, '') as string;
}
/** (over the computer's own network: `fetch` has none in the tests) */
const ask = (url: string, headers = {}) => axios.get(url, { adapter: 'http', headers, validateStatus: () => true });
const html = async (url: string) => (await ask(url, { accept: 'text/html' })).data as string;
/** where a page's requests to `url` go, by XMLHttpRequest (axios) and by fetch */
function goesTo(page: string, url: string | URL): string[] {
  const went: string[] = [];
  class XMLHttpRequest { open(_method: string, to: string | URL) { went.push(String(to)); } }
  const window = { XMLHttpRequest, fetch: (to: string | URL) => { went.push(String(to)); } };
  new Function('window', /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? '')(window);
  new window.XMLHttpRequest().open('GET', url);
  window.fetch(url);
  return went;
}

it('a page of the preview, whatever its address, asks this server in place of monobank, and everyone else as ever', async () => {
  const site = await start();
  for (const address of ['/', '/app', '/index.html', '/demo?a=1']) {
    const page = await html(site + address);
    expect(page).toContain('<title>$& App</title>');
    expect(goesTo(page, 'https://api.monobank.ua/bank/currency')).toEqual(['/local-monobank/bank/currency', '/local-monobank/bank/currency']);
    expect(goesTo(page, new URL('https://api.monobank.ua/personal/client-info'))[0]).toBe('/local-monobank/personal/client-info');
    expect(goesTo(page, 'https://api.binance.com/api')).toEqual(['https://api.binance.com/api', 'https://api.binance.com/api']);
  }
});

it('gives made-up rates, and says that no balances are to be had', async () => {
  const site = await start();
  const rates = (await ask(site + '/local-monobank/bank/currency')).data as { currencyCodeA: number, currencyCodeB: number, date: number, rateBuy: number, rateSell: number }[];
  const [dollar] = rates;
  expect([dollar.currencyCodeA, dollar.currencyCodeB, dollar.rateBuy < dollar.rateSell]).toEqual([840, 980, true]);
  expect(Math.abs(dollar.date - Date.now() / 1000)).toBeLessThan(60);
  const balances = await ask(site + '/local-monobank/personal/client-info', { 'X-Token': 'secret' });
  expect(balances.status).toBe(503);
  expect(balances.data).toEqual({ errorDescription: 'monobank is switched off in this preview (npm run preview:monobank asks it)' });
});

it('with the flag the page is as built: monobank itself is asked', async () => {
  const site = await start('real-monobank');
  const page = await html(site + '/app');
  expect(page).not.toContain('<script>');
  expect(goesTo(page, 'https://api.monobank.ua/bank/currency')[0]).toBe('https://api.monobank.ua/bank/currency');
});

it('is of the preview alone: it has no part in the site\'s build, nor in npm run dev', () => {
  expect(Object.keys(previewMonobank()).sort()).toEqual(['configurePreviewServer', 'name']);
});
