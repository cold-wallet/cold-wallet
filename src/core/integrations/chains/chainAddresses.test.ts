import { isOfNetwork, keptAddress, networkOfAddress, parseTonAddress, sameAddressKey, tonFriendly, tonRawOf, tronAddressCheck, widerKey } from './chainAddresses';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TON_RAW = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
const TON_SHOWN = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';

describe('a Tron address', () => {
  it('is one with its check digits right', () => {
    expect(tronAddressCheck(TRON)).toBe('ok');
    expect(tronAddressCheck(TRON.slice(0, -1) + 'u')).toBe('checksum');
  });

  it('is none in another case, or of another network', () => {
    expect(tronAddressCheck(TRON.toLowerCase())).toBeNull();
    expect(tronAddressCheck('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toBeNull();
    expect(tronAddressCheck('T' + TRON.slice(2))).toBeNull();
  });
});

describe('a TON address', () => {
  it('is the same account however it is written', () => {
    const account = { workchain: 0, hash: TON_RAW.slice(2) };
    for (const text of ['EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', TON_SHOWN, TON_RAW, TON_RAW.toUpperCase().replace('0X', '0x'),
      'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id/sDs']) {
      expect([text, parseTonAddress(text)]).toEqual([text, account]);
    }
    expect(tonFriendly(account)).toBe(TON_SHOWN);
    expect(tonRawOf(TON_SHOWN)).toBe(TON_RAW);
  });

  it('of the masterchain keeps it', () => {
    const master = { workchain: -1, hash: 'ab'.repeat(32) };
    expect(parseTonAddress(tonFriendly(master))).toEqual(master);
    expect(tonRawOf(`-1:${'ab'.repeat(32)}`)).toBe(`-1:${'ab'.repeat(32)}`);
  });

  it('with a character wrong, or of the test network, is said so', () => {
    expect(parseTonAddress('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDt')).toBe('checksum');
    expect(parseTonAddress('kQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_ntm')).toBe('testnet');
    expect(parseTonAddress('hello')).toBeNull();
    expect(tonRawOf('kQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_ntm')).toBeNull();
  });
});

describe('an address kept', () => {
  it('is of its network, by its form', () => {
    expect(networkOfAddress('0x00000000000000000000000000000000000000AA')).toBe('evm');
    expect(networkOfAddress(TRON)).toBe('tron');
    expect(networkOfAddress(TON_RAW)).toBe('ton');
    expect(networkOfAddress('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBe('bitcoin');
    expect(networkOfAddress('LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9')).toBe('litecoin');
    expect(networkOfAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe('solana');
    expect(keptAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
    // (base58, but not 32 bytes: a private key, a Tron one's length)
    expect(networkOfAddress('4' + 'z'.repeat(87))).toBeNull();
    expect(networkOfAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4w')).toBeNull();
  });

  it('of a wallet\'s key that may be Bitcoin\'s or Litecoin\'s is of both, and the same key however it is written', () => {
    const xpub = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
    expect(isOfNetwork(xpub, 'bitcoin')).toBe(true);
    expect(isOfNetwork(xpub, 'litecoin')).toBe(true);
    expect(isOfNetwork('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', 'litecoin')).toBe(false);
    expect(keptAddress(`pkh([73c5da0a/44'/0'/0']${xpub}/<0;1>/*)`)).toBe(`pkh(${xpub})`);
    expect(sameAddressKey(`pkh(${xpub})`)).toBe(sameAddressKey(xpub));
    expect(keptAddress('BC1QXY2KGDYGJRSQTZQ2N0YRF2493P83KKFJHX0WLH')).toBe('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh');
    // (wider: each kind of the other's on each network, and more)
    expect(widerKey(xpub, `wpkh(${xpub})`)).toBe(true);
    expect(widerKey(`wpkh(${xpub})`, xpub)).toBe(false);
    expect(widerKey(`pkh(${xpub})`, `wpkh(${xpub})`)).toBe(false);
    expect(widerKey(xpub, xpub)).toBe(false);
    expect(widerKey(xpub, 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBe(false);
  });

  it('is written one way: EVM in lower case, Tron as it is, TON as wallets show it', () => {
    expect(keptAddress('0x00000000000000000000000000000000000000AA')).toBe('0x00000000000000000000000000000000000000aa');
    expect(keptAddress(TRON)).toBe(TRON);
    expect(keptAddress(TON_RAW)).toBe(TON_SHOWN);
    expect(keptAddress('nope')).toBeNull();
  });
});
