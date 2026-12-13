import type { Plugin } from 'vite';

const BY_CLASS_NAME = '(hash.create()).constructor.name.toLowerCase()';
const BY_LENGTH = "('sha' + hash.outputLen * 8)";

/** ccxt takes the digest an RSA signature names ("sha256") from the name of the hash's class. Minified, the class
 *  has another name, the signature names no digest, and the exchange turns it down. The digest's length says the
 *  same of those ccxt signs with (SHA-2), whatever the class is called. */
export const ccxtRsaDigest = (): Plugin => ({
  name: 'ccxt-rsa-digest',
  transform(code, id) {
    if (!/\/ccxt\/js\/src\/base\/functions\/rsa\.js(\?|$)/.test(id)) return null;
    // another ccxt: look at how it names the digest now, rather than ship signatures no exchange takes
    if (!code.includes(BY_CLASS_NAME)) this.error('ccxt names the RSA digest in another way now: see scripts/ccxtRsaDigest.ts');
    return { code: code.replace(BY_CLASS_NAME, BY_LENGTH), map: null };
  },
});
