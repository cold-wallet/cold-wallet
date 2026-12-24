import { addressProblem, detectAddress } from './detectAddress';

const EVM = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';

describe('a pasted address', () => {
  it('of an EVM network is taken however it was copied, in lower case', () => {
    const it = { kind: 'evm', address: EVM.toLowerCase() };
    for (const text of [EVM, EVM.toLowerCase(), '0x' + EVM.slice(2).toUpperCase(), '0X' + EVM.slice(2), `  ${EVM}\n`, EVM.slice(0, 20) + '\n' + EVM.slice(20),
      '\u200e' + EVM, `ethereum:${EVM}`, `ethereum:${EVM}@1`, `ethereum:${EVM}@0x1`, `ethereum:pay-${EVM}`, `base:${EVM}`]) {
      expect(detectAddress(text)).toEqual(it);
    }
  });

  it('with a character wrong is told by its letters\' case', () => {
    expect(detectAddress(EVM.replace('b223', 'b224'))).toEqual({ kind: 'wrong', why: 'checksum' });
  });

  it('of Solana is taken as it is written, from a link to pay to it too', () => {
    const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    expect(detectAddress(USDC_MINT)).toEqual({ kind: 'solana', address: USDC_MINT });
    expect(detectAddress(`solana:${USDC_MINT}?amount=1&label=x`)).toEqual({ kind: 'solana', address: USDC_MINT });
    // (beginning as a Bitcoin one does: no check digits of its own to fail)
    expect(detectAddress('bc1qweHNNwLCGrQQttiqsiPpj4XVPPsrnAo5UYRNqQL')).toEqual({ kind: 'solana', address: 'bc1qweHNNwLCGrQQttiqsiPpj4XVPPsrnAo5UYRNqQL' });
    // (a private key, 64 bytes, is none)
    expect(detectAddress('4' + 'z'.repeat(87)).kind).toBe('wrong');
  });

  it('of another network is told which', () => {
    const networks = {
      DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L: 'Dogecoin',
    };
    Object.entries(networks).forEach(([text, network]) => expect([text, detectAddress(text)]).toEqual([text, { kind: 'other', network }]));
    expect(addressProblem(detectAddress('DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'))).toMatch(/^A Dogecoin address\. Dogecoin isn’t supported yet/);
  });

  it('of Bitcoin or Litecoin is taken as it is kept, from a link to pay to it too; a wallet\'s key, as one', () => {
    const address = (kind: string, text: string) => ({ kind, address: text, key: false, either: false });
    const btc = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
    for (const text of [btc, btc.toUpperCase(), `bitcoin:${btc}?amount=0.1&label=x`, `BITCOIN:${btc}`]) {
      expect([text, detectAddress(text)]).toEqual([text, address('bitcoin', btc)]);
    }
    expect(detectAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toEqual(address('bitcoin', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'));
    expect(detectAddress('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).toEqual(address('bitcoin', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'));
    expect(detectAddress('LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9')).toEqual(address('litecoin', 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9'));
    expect(detectAddress(`litecoin:LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9?amount=1`)).toEqual(address('litecoin', 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9'));
    const zpub = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
    expect(detectAddress(`  ${zpub}\n`)).toEqual({ kind: 'bitcoin', address: zpub, key: true, either: true });
    expect(detectAddress(btc.replace('wlh', 'wlj'))).toEqual({ kind: 'wrong', why: 'checksum' });
    expect(detectAddress('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toEqual({ kind: 'wrong', why: 'testnet' });
  });

  it('of Tron is taken as it is written; one with a character wrong isn\'t', () => {
    const tron = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    for (const text of [` ${tron}\n`, `tron:${tron}`, `tron:${tron}?amount=1`]) expect(detectAddress(text)).toEqual({ kind: 'tron', address: tron });
    expect(detectAddress(tron.slice(0, -1) + 'u')).toEqual({ kind: 'wrong', why: 'checksum' });
    expect(detectAddress(tron.toLowerCase())).toEqual({ kind: 'wrong', why: 'unknown' });
  });

  it('of TON is taken however it is written, as wallets show it now', () => {
    const shown = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';
    // (as a wallet's QR has it)
    for (const text of [`ton://transfer/${shown}`, `ton://transfer/${shown}?amount=1&text=x`]) expect(detectAddress(text)).toEqual({ kind: 'ton', address: shown });
    for (const text of ['EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', shown, 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id/sDs',
      '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe']) {
      expect([text, detectAddress(text)]).toEqual([text, { kind: 'ton', address: shown }]);
    }
    expect(detectAddress('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDt')).toEqual({ kind: 'wrong', why: 'checksum' });
    // (the test network's)
    expect(detectAddress('kQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_ntm')).toEqual({ kind: 'wrong', why: 'testnet' });
    expect(addressProblem({ kind: 'wrong', why: 'testnet' })).toMatch(/^Of a test network/);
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
    expect(addressProblem({ kind: 'wrong', why: 'unknown' })).toMatch(/No private keys or phrases are needed/);
  });

  it('that isn\'t one says what it should be', () => {
    expect(detectAddress('0xC02aaA39b2')).toEqual({ kind: 'wrong', why: 'evm' });
    expect(detectAddress('vitalik.eth')).toEqual({ kind: 'wrong', why: 'name' });
    expect(detectAddress('bitcoin')).toEqual({ kind: 'wrong', why: 'unknown' });
    expect(detectAddress('  ')).toEqual({ kind: 'empty' });
  });
});
