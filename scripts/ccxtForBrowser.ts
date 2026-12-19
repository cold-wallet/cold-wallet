import type { Plugin } from 'vite';

const BY_CLASS_NAME = '(hash.create()).constructor.name.toLowerCase()';
const BY_LENGTH = "('sha' + hash.outputLen * 8)";
const NOTHING = '\0ccxt'; // (the file ccxt is built into is named after it)

/** What ccxt needs to be built for the browser. */
export const ccxtForBrowser = (): Plugin => ({
  name: 'ccxt-for-browser',
  enforce: 'pre',
  resolveId: (id, importer = '') =>
    // Node's HTTP client: ccxt asks for it only in Node, and it can't be built for a browser
    (id === 'undici' && /\/ccxt\/js\//.test(importer)) ||
    // live connections and prediction markets, a third of ccxt: the app asks only for balances
    (/^\.\/src\/(pro|prediction)\//.test(id) && /\/ccxt\/js\/ccxt\.js(\?|$)/.test(importer))
      ? NOTHING
      : null,
  load: (id) => (id === NOTHING ? 'export default undefined;' : null),
  // ccxt takes the digest an RSA signature names ("sha256") from the name of the hash's class. Minified, the class
  // has another name, the signature names no digest, and the exchange turns it down. The digest's length says the
  // same of those ccxt signs with (SHA-2), whatever the class is called.
  transform(code, id) {
    if (!/\/ccxt\/js\/src\/base\/functions\/rsa\.js(\?|$)/.test(id)) return null;
    // another ccxt: look at how it names the digest now, rather than ship signatures no exchange takes
    if (!code.includes(BY_CLASS_NAME)) this.error('ccxt names the RSA digest in another way now: see scripts/ccxtForBrowser.ts');
    return { code: code.replace(BY_CLASS_NAME, BY_LENGTH), map: null };
  },
});

const NO_WS = '\0ccxt-ws';

/** The development server, which hands ccxt to the browser file by file, as it is (the build turns these so itself):
 *  - the modules of ccxt written for Node (its `Long`, which every exchange imports) given an export the browser takes;
 *  - Node's WebSockets, which ccxt imports for its live connections, are the browser's own. */
export const ccxtCommonJsInDev = (): Plugin => ({
  name: 'ccxt-commonjs-in-dev',
  apply: 'serve',
  enforce: 'pre',
  resolveId: (id, importer = '') => (id === 'ws' && /\/ccxt\/js\//.test(importer) ? NO_WS : null),
  load: (id) => (id === NO_WS ? 'export default globalThis.WebSocket; export const createWebSocketStream = undefined;' : null),
  transform: (code, id) => (/\/node_modules\/ccxt\/js\/.*\.cjs(\?|$)/.test(id)
    ? { code: `const module = { exports: {} }; const exports = module.exports;\n${code}\nexport default module.exports;`, map: null }
    : null),
});
