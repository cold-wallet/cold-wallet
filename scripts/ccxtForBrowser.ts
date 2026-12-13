import type { Plugin } from 'vite';

const BY_CLASS_NAME = '(hash.create()).constructor.name.toLowerCase()';
const BY_LENGTH = "('sha' + hash.outputLen * 8)";
const NOTHING = '\0ccxt'; // (the file ccxt is built into is named after it)

/** What ccxt needs to be built for the browser. */
export const ccxtForBrowser = (): Plugin => ({
  name: 'ccxt-for-browser',
  enforce: 'pre',
  // Node's HTTP client: ccxt asks for it only in Node, and it can't be built for a browser
  resolveId: (id, importer) => (id === 'undici' && importer && /\/ccxt\/js\//.test(importer) ? NOTHING : null),
  load: (id) => (id === NOTHING ? 'export {};' : null),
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
