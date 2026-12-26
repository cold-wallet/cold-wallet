// scripts/previewMonobank.ts — `npm run preview` doesn't ask monobank: it answers an address once a minute, and each look
// at the built app would take that minute from a wallet open beside it. The build itself stays as it goes to the site: only
// the page this server gives sends those requests here, and they get an answer made up. `npm run preview:monobank` asks
// monobank itself.
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';

/** the mode Vite is started in to ask monobank itself */
export const REAL_MONOBANK = 'real-monobank';

const MONOBANK = 'https://api.monobank.ua';
const HERE = '/local-monobank';

/** hryvnias (980) for a dollar, a euro, a pound, a zloty; dollars for a euro */
const RATES = [[840, 980, 44, 44.5], [978, 980, 51, 51.8], [826, 980, 58, 60], [985, 980, 12, 12.3], [978, 840, 1.15, 1.17]];

/** Runs in the page, before anything else. */
const SEND_HERE = `<script>(function () {
  var here = function (url) { return String(url).indexOf('${MONOBANK}/') === 0 ? String(url).replace('${MONOBANK}', '${HERE}') : url; };
  var open = window.XMLHttpRequest.prototype.open, ask = window.fetch;
  window.XMLHttpRequest.prototype.open = function (method, url) {
    return open.apply(this, [method, here(url)].concat([].slice.call(arguments, 2)));
  };
  window.fetch = function (url, init) { return ask.call(window, here(url), init); };
})();</script>`;

const json = (response: ServerResponse, status: number, body: unknown) =>
  void response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));

export const previewMonobank = (): Plugin => ({
  name: 'preview-monobank',
  configurePreviewServer(server) {
    const { mode, logger, root, build } = server.config;
    if (mode === REAL_MONOBANK) {
      logger.info('  monobank: asked for real');
      return;
    }
    logger.info('  monobank: not asked, made-up rates (npm run preview:monobank asks it)');
    server.middlewares.use(HERE, (request, response) => {
      if (request.url?.startsWith('/bank/currency')) {
        const date = Math.floor(Date.now() / 1000);
        json(response, 200, RATES.map(([currencyCodeA, currencyCodeB, rateBuy, rateSell]) => ({ currencyCodeA, currencyCodeB, date, rateBuy, rateSell })));
        return;
      }
      json(response, 503, { errorDescription: 'monobank is switched off in this preview (npm run preview:monobank asks it)' });
    });
    // (asked for by its name, the page would be given as it is in the build)
    server.middlewares.use((request, _response, next) => {
      request.url = request.url?.replace(/^\/index\.html(?=$|\?)/, '/');
      next();
    });
    // after Vite has said which addresses are the app's, before it gives the page itself
    return () => {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/index.html') { next(); return; }
        const page = readFileSync(path.resolve(root, build.outDir, 'index.html'), 'utf8');
        response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' })
          .end(page.replace('<head>', () => '<head>' + SEND_HERE));
      });
    };
  },
});
