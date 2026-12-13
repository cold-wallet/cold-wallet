import { addressProblem, detectAddress } from './detectAddress';

const EVM = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';

describe('a pasted address', () => {
  it('of an EVM network is taken however it was copied, in lower case', () => {
    const it = { kind: 'evm', address: EVM.toLowerCase() };
    for (const text of [EVM, EVM.toLowerCase(), '0x' + EVM.slice(2).toUpperCase(), '0X' + EVM.slice(2), `  ${EVM}\n`, EVM.slice(0, 20) + '\n' + EVM.slice(20),
      '\u200e' + EVM, `ethereum:${EVM}`, `ethereum:${EVM}@1`, `ethereum:pay-${EVM}`, `base:${EVM}`]) {
      expect(detectAddress(text)).toEqual(it);
    }
  });

  it('with a character wrong is told by its letters\' case', () => {
    expect(detectAddress(EVM.replace('b223', 'b224'))).toEqual({ kind: 'wrong', why: 'checksum' });
  });

  it('of another network is told which', () => {
    const networks = {
      bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh: 'Bitcoin',
      bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr: 'Bitcoin',
      '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa': 'Bitcoin',
      '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy': 'Bitcoin',
      TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: 'Tron',
      'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs': 'TON',
      EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'Solana',
      LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9: 'Litecoin',
      DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L: 'Dogecoin',
    };
    Object.entries(networks).forEach(([text, network]) => expect([text, detectAddress(text)]).toEqual([text, { kind: 'other', network }]));
    expect(addressProblem(detectAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'))).toMatch(/^A Bitcoin address\. Bitcoin isn’t supported yet/);
  });

  it('in a link to pay isn\'t taken: it is whoever asks for the money, or the token\'s contract', () => {
    const other = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
    for (const link of [`ethereum:${EVM}@1/transfer?address=${other}&uint256=1`, `ethereum:${EVM}/approve?address=${other}`,
      `ethereum:${EVM}?value=1`, `ethereum:pay-${EVM}@1?value=1`]) {
      expect([link, detectAddress(link)]).toEqual([link, { kind: 'wrong', why: 'payment' }]);
    }
    expect(addressProblem({ kind: 'wrong', why: 'payment' })).toMatch(/^This is a payment link/);
  });

  it('a key or a phrase is no address, as any other text', () => {
    const key = 'ab'.repeat(32);
    for (const text of [key, '0x' + key, 'test '.repeat(11) + 'junk']) expect(detectAddress(text)).toEqual({ kind: 'wrong', why: 'unknown' });
    expect(addressProblem({ kind: 'wrong', why: 'unknown' })).toMatch(/No keys or phrases are needed/);
  });

  it('that isn\'t one says what it should be', () => {
    expect(detectAddress('0xC02aaA39b2')).toEqual({ kind: 'wrong', why: 'evm' });
    expect(detectAddress('vitalik.eth')).toEqual({ kind: 'wrong', why: 'name' });
    expect(detectAddress('bitcoin')).toEqual({ kind: 'wrong', why: 'unknown' });
    expect(detectAddress('  ')).toEqual({ kind: 'empty' });
  });
});
