import { keptAddress, networkOfAddress, parseTonAddress, tonFriendly, tonRawOf, tronAddressCheck } from './chainAddresses';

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
    expect(networkOfAddress('bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh')).toBeNull();
  });

  it('is written one way: EVM in lower case, Tron as it is, TON as wallets show it', () => {
    expect(keptAddress('0x00000000000000000000000000000000000000AA')).toBe('0x00000000000000000000000000000000000000aa');
    expect(keptAddress(TRON)).toBe(TRON);
    expect(keptAddress(TON_RAW)).toBe(TON_SHOWN);
    expect(keptAddress('nope')).toBeNull();
  });
});
