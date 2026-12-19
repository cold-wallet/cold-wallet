import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { isTold, keyAddress, parseUtxo, UtxoKey, utxoKeyOf } from './utxoKeys';

// the test vectors of BIP 44, 49, 84 and 86: the keys of "abandon abandon … about", account 0
const XPUB_44 = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
const YPUB_49 = 'ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP';
const ZPUB_84 = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const XPUB_86 = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';

const b58 = createBase58check(sha256);
/** the same key with another prefix */
const asVersion = (key: string, version: number) => {
  const bytes = b58.decode(key);
  return b58.encode(Uint8Array.from([version >>> 24, (version >>> 16) & 255, (version >>> 8) & 255, version & 255, ...bytes.slice(4)]));
};

describe('a key\'s addresses', () => {
  it('are those of the test vectors, of each kind', () => {
    expect(keyAddress(utxoKeyOf(XPUB_44) as UtxoKey, 'bitcoin', 'p2pkh', 0, 0)).toBe('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
    expect(keyAddress(utxoKeyOf(XPUB_44) as UtxoKey, 'bitcoin', 'p2pkh', 1, 0)).toBe('1J3J6EvPrv8q6AC3VCjWV45Uf3nssNMRtH');
    expect(keyAddress(utxoKeyOf(YPUB_49) as UtxoKey, 'bitcoin', 'p2sh-p2wpkh', 0, 0)).toBe('37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf');
    expect(keyAddress(utxoKeyOf(ZPUB_84) as UtxoKey, 'bitcoin', 'p2wpkh', 0, 0)).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    expect(keyAddress(utxoKeyOf(ZPUB_84) as UtxoKey, 'bitcoin', 'p2wpkh', 0, 1)).toBe('bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g');
    expect(keyAddress(utxoKeyOf(ZPUB_84) as UtxoKey, 'bitcoin', 'p2wpkh', 1, 0)).toBe('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el');
    expect(keyAddress(utxoKeyOf(XPUB_86) as UtxoKey, 'bitcoin', 'p2tr', 0, 0)).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
    expect(keyAddress(utxoKeyOf(XPUB_86) as UtxoKey, 'bitcoin', 'p2tr', 1, 0)).toBe('bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7');
  });

  it('on Litecoin are its own forms of the same keys', () => {
    const key = utxoKeyOf(ZPUB_84) as UtxoKey;
    const ltc = parseUtxo(keyAddress(key, 'litecoin', 'p2wpkh', 0, 0));
    expect(ltc).toMatchObject({ type: 'address', network: 'litecoin' });
    expect(keyAddress(key, 'litecoin', 'p2pkh', 0, 0)).toMatch(/^L/);
    expect(keyAddress(key, 'litecoin', 'p2sh-p2wpkh', 0, 0)).toMatch(/^M/);
    expect(parseUtxo(keyAddress(key, 'litecoin', 'p2pkh', 0, 0))).toMatchObject({ network: 'litecoin' });
  });
});

describe('what a text is', () => {
  it('a Bitcoin or Litecoin address, as it is kept', () => {
    expect(parseUtxo('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toEqual({ type: 'address', network: 'bitcoin', address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' });
    expect(parseUtxo('BC1QXY2KGDYGJRSQTZQ2N0YRF2493P83KKFJHX0WLH')).toMatchObject({ address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' });
    expect(parseUtxo('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr')).toMatchObject({ network: 'bitcoin' });
    expect(parseUtxo('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA')).toMatchObject({ network: 'bitcoin' });
    expect(parseUtxo('37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf')).toMatchObject({ network: 'bitcoin' });
    expect(parseUtxo('MEGs1fGus7ZButGD13GbSf9Cp1DRhEqfas')).toMatchObject({ network: 'litecoin' });
    expect(parseUtxo('ltc1qx9gdy76jcqcwc50xerpy0wykm3nn3n96tysav3')).toMatchObject({ network: 'litecoin' });
  });

  it('one with a character wrong, or of a test network, is told so; a mix of cases or a private key is none', () => {
    expect(parseUtxo('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlj')).toBe('checksum');
    expect(parseUtxo('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabB')).toBe('checksum');
    expect(parseUtxo(ZPUB_84.slice(0, -1) + 't')).toBe('checksum');
    // (a Taproot address checked as a version 0 one's would be: BIP 350)
    expect(parseUtxo('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr'.replace('5cyx', '5cyz'))).toBe('checksum');
    expect(parseUtxo('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toBe('testnet');
    expect(parseUtxo(asVersion(ZPUB_84, 0x043587cf))).toBe('testnet');
    expect(parseUtxo('bc1qXY2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBeNull();
    expect(parseUtxo(asVersion(ZPUB_84, 0x04b2430c))).toBeNull(); // zprv's prefix
    expect(parseUtxo('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')).toBeNull();
  });

  it('a key: the kinds of address its prefix says, on each network it may be of', () => {
    expect(utxoKeyOf(XPUB_44)?.kinds).toEqual({ bitcoin: ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh', 'p2tr'], litecoin: ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh'] });
    expect(utxoKeyOf(YPUB_49)?.kinds).toEqual({ bitcoin: ['p2sh-p2wpkh'], litecoin: ['p2sh-p2wpkh'] });
    expect(utxoKeyOf(ZPUB_84)?.kinds).toEqual({ bitcoin: ['p2wpkh'], litecoin: ['p2wpkh'] });
    expect(utxoKeyOf(asVersion(XPUB_44, 0x019da462))?.kinds).toEqual({ litecoin: ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh'] });
    expect(utxoKeyOf(asVersion(YPUB_49, 0x01b26ef6))?.kinds).toEqual({ litecoin: ['p2sh-p2wpkh'] });
  });

  it('a key with a descriptor: the kind it says, kept without where it is from and its lines', () => {
    const tr = utxoKeyOf(`tr([73c5da0a/86'/0'/0']${XPUB_86}/<0;1>/*)#abcd1234`);
    expect(tr).toMatchObject({ kept: `tr(${XPUB_86})`, kinds: { bitcoin: ['p2tr'] } });
    expect(utxoKeyOf(`sh(wpkh([73c5da0a/49h/0h/0h]${XPUB_44}/0/*))`)).toMatchObject({ kept: `sh(wpkh(${XPUB_44}))`,
      kinds: { bitcoin: ['p2sh-p2wpkh'], litecoin: ['p2sh-p2wpkh'] } });
    expect(utxoKeyOf(`wpkh(${XPUB_44})`)?.kinds).toEqual({ bitcoin: ['p2wpkh'], litecoin: ['p2wpkh'] });
    expect(utxoKeyOf(`wpkh(${XPUB_44}/2/*)`)).toBeNull();
    expect(utxoKeyOf(`wsh(${XPUB_44})`)).toBeNull();
  });

  it('the same key however it is written is the same', () => {
    expect(utxoKeyOf(asVersion(XPUB_44, 0x04b24746))?.id).toBe(utxoKeyOf(XPUB_44)?.id);
    expect(utxoKeyOf(`pkh(${XPUB_44})`)?.id).toBe(utxoKeyOf(XPUB_44)?.id);
    expect(utxoKeyOf(ZPUB_84)?.id).not.toBe(utxoKeyOf(XPUB_44)?.id);
  });
});

describe('what a text was told to be', () => {
  it('is kept of an address or a key only: any other text pasted isn\'t', () => {
    const key = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
    expect(parseUtxo(key)).toBe(parseUtxo(key));
    expect(isTold(key)).toBe(true);
    const words = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const wrong = key.slice(0, -1) + (key.endsWith('j') ? 'k' : 'j');
    for (const text of [words, words.replace(/ /g, ''), wrong, 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx']) {
      parseUtxo(text);
      expect(isTold(text)).toBe(false);
    }
  });
});
