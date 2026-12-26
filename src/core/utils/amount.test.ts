import {
  MAX_ASSET_NAME_LENGTH, amountScale, defaultAssetName, isAmountInputAllowed, normalizeAmount, validateAmount, validateAssetName,
} from './amount';

describe('validateAmount', () => {
  it('strips trailing zeros (the long "1012.000…" case)', () => {
    expect(validateAmount('1012.0000000000000000000', 2)).toEqual({ ok: true, value: '1012' });
    expect(validateAmount('1012.0000000000000000000123', 2)).toEqual({ ok: true, value: '1012' });
    expect(validateAmount('1012.50', 2)).toEqual({ ok: true, value: '1012.5' });
  });

  it('rounds half-up to the currency scale, carrying into the integer part', () => {
    expect(normalizeAmount('1.005', 2)).toBe('1.01');
    expect(normalizeAmount('1.004', 2)).toBe('1');
    expect(normalizeAmount('9.999', 2)).toBe('10');
    expect(normalizeAmount('1234.5', 0)).toBe('1235'); // JPY
    expect(normalizeAmount('0.123456789', 8)).toBe('0.12345679');
  });

  it('accepts thousands separators, spaces and exponents', () => {
    expect(normalizeAmount(' 1,234,567.89 ', 2)).toBe('1234567.89');
    expect(normalizeAmount('1e-7', 8)).toBe('0.0000001');
    expect(normalizeAmount('2.5E3', 2)).toBe('2500');
    expect(normalizeAmount(42, 2)).toBe('42');
    expect(normalizeAmount('.5', 2)).toBe('0.5');
    expect(normalizeAmount('007', 2)).toBe('7');
  });

  it('keeps precision Number() would lose', () => {
    expect(normalizeAmount('123456789012345.123456789', 9)).toBe('123456789012345.123456789');
  });

  it('accepts meme-coin sized holdings (trillions and beyond) exactly', () => {
    expect(normalizeAmount('4200000000000000000', 8)).toBe('4200000000000000000'); // BabyDoge-scale supply
    expect(normalizeAmount('123456789012345678901234567.5', 8)).toBe('123456789012345678901234567.5');
    expect(normalizeAmount('999999999999999999999999999999', 0)).toBe('999999999999999999999999999999'); // 30 digits
  });

  it('rejects empty, junk, zero, negative and too-large values with a reason', () => {
    expect(validateAmount('', 2)).toEqual({ ok: false, error: 'empty' });
    expect(validateAmount(null, 2)).toEqual({ ok: false, error: 'empty' });
    expect(validateAmount('   ', 2)).toEqual({ ok: false, error: 'empty' });
    expect(validateAmount('abc', 2)).toEqual({ ok: false, error: 'invalid' });
    expect(validateAmount('1.2.3', 2)).toEqual({ ok: false, error: 'invalid' });
    expect(validateAmount('-5', 2)).toEqual({ ok: false, error: 'invalid' });
    expect(validateAmount('.', 2)).toEqual({ ok: false, error: 'invalid' });
    expect(validateAmount('0', 2)).toEqual({ ok: false, error: 'zero' });
    expect(validateAmount('0.004', 2)).toEqual({ ok: false, error: 'zero' }); // rounds to 0
    expect(validateAmount('1' + '0'.repeat(30), 2)).toEqual({ ok: false, error: 'too-large' }); // 31 digits
    expect(validateAmount('9'.repeat(30) + '.999', 2)).toEqual({ ok: false, error: 'too-large' }); // rounds up past the cap
    expect(validateAmount('9'.repeat(200), 2)).toEqual({ ok: false, error: 'too-large' }); // pasted junk
  });
});

describe('isAmountInputAllowed', () => {
  it('caps the integer part while typing, ignoring leading zeros', () => {
    expect(isAmountInputAllowed('9'.repeat(30))).toBe(true);
    expect(isAmountInputAllowed('9'.repeat(31))).toBe(false);
    expect(isAmountInputAllowed('000123.45')).toBe(true);
    expect(isAmountInputAllowed('')).toBe(true);
  });
});

describe('amountScale', () => {
  it('uses ISO minor units for fiat, incl. 0 and metals', () => {
    expect(amountScale('EUR', 'fiat')).toBe(2);
    expect(amountScale('jpy', 'fiat')).toBe(0);
    expect(amountScale('XAU', 'fiat')).toBe(8); // no ISO minor unit
  });
  it('uses exchange precision, then the stored scale, then 8 for crypto', () => {
    expect(amountScale('BTC', 'crypto', 6, 8)).toBe(6);
    expect(amountScale('BTC', 'crypto', null, 5)).toBe(5);
    expect(amountScale('NEWCOIN', 'crypto')).toBe(8);
    expect(amountScale('NEWCOIN', 'crypto', 40)).toBe(18); // clamped
  });
  it("doesn't give a coin whose ticker is a fiat code the fiat's decimals", () => {
    expect(amountScale('ALL', 'crypto')).toBe(8);
    expect(amountScale('ALL', 'crypto', 4)).toBe(4);
    expect(amountScale('ALL', 'fiat')).toBe(2);
  });
});

describe('validateAssetName', () => {
  it('trims and collapses whitespace', () => {
    expect(validateAssetName('  EUR   jar  monobank ')).toEqual({ ok: true, value: 'EUR jar monobank' });
  });
  it('rejects whitespace-only and empty names', () => {
    expect(validateAssetName('   ')).toEqual({ ok: false, error: 'empty' });
    expect(validateAssetName(null)).toEqual({ ok: false, error: 'empty' });
  });
  it('counts characters, not UTF-16 units', () => {
    expect(validateAssetName('🙂'.repeat(MAX_ASSET_NAME_LENGTH)).ok).toBe(true);
    expect(validateAssetName('🙂'.repeat(MAX_ASSET_NAME_LENGTH + 1))).toEqual({ ok: false, error: 'too-long' });
  });
});

describe('defaultAssetName', () => {
  it('uses "<TICKER> amount" when it fits and the ticker alone (cut) when it does not', async () => {
    const { defaultAssetName } = await import('./amount');
    expect(defaultAssetName('EUR')).toBe('EUR amount');
    const long = 'HIXOKDKEKJCJDKSICNDNAIAIHSBZNNXNXNDUJE'; // a real 38-char CoinGecko ticker
    expect(defaultAssetName(long)).toBe(long);
    expect(validateAssetName(defaultAssetName(long)).ok).toBe(true);
    expect(Array.from(defaultAssetName('X'.repeat(60))).length).toBe(MAX_ASSET_NAME_LENGTH);
  });
});

describe('sanitizeAmountInput', () => {
  const run = async (raw: string, scale: number) => (await import('./amount')).sanitizeAmountInput(raw, scale);
  const NAN = { value: null, notice: 'not-a-number' };

  it('accepts digits and one dot', async () => {
    expect(await run('1.5', 8)).toEqual({ value: '1.5', notice: null });
    expect(await run('12.', 2)).toEqual({ value: '12.', notice: null });   // trailing dot while typing
    expect(await run('.', 2)).toEqual({ value: '0.', notice: null });      // dot first
    expect(await run('.5', 2)).toEqual({ value: '0.5', notice: null });
    expect(await run('007', 2)).toEqual({ value: '7', notice: null });
    expect(await run('', 2)).toEqual({ value: '', notice: null });
  });

  it('rejects any other character instead of stripping it', async () => {
    expect(await run('1,5', 8)).toEqual(NAN);        // comma: never a decimal, never dropped into 15
    expect(await run('1,234.56', 2)).toEqual(NAN);
    expect(await run('1 234', 2)).toEqual(NAN);      // grouping space
    expect(await run('$12', 2)).toEqual(NAN);        // currency symbol
    expect(await run('1.5e-7', 8)).toEqual(NAN);     // would otherwise read as 1.57
    expect(await run('2E3', 2)).toEqual(NAN);
    expect(await run('1.5k', 2)).toEqual(NAN);
    expect(await run('-100', 2)).toEqual(NAN);
    expect(await run('\u22125', 2)).toEqual(NAN);
    expect(await run('+5', 2)).toEqual(NAN);
    expect(await run('0.25 BTC', 8)).toEqual(NAN);
  });

  it('rejects a second dot wherever it is typed, so the point never moves', async () => {
    const TWO = { value: null, notice: 'two-dots' };
    expect(await run('1.2.34', 2)).toEqual(TWO);   // 12.34, dot between 1 and 2
    expect(await run('12.3.4', 2)).toEqual(TWO);   // 12.34, dot between 3 and 4
    expect(await run('.12.34', 2)).toEqual(TWO);   // dot at the very start
    expect(await run('12.34.', 2)).toEqual(TWO);   // dot at the end
    expect(await run('1..', 2)).toEqual(TWO);      // two in a row
    expect(await run('1.234.567', 2)).toEqual(TWO); // EU thousands paste
  });

  it('rejects more decimals than allowed instead of dropping digits', async () => {
    expect(await run('1.923', 2)).toEqual({ value: null, notice: 'too-many-decimals' }); // 1.23, 9 after the dot
    expect(await run('12.', 0)).toEqual({ value: null, notice: 'no-decimals' });          // JPY
    expect(await run('1.12345678', 8)).toEqual({ value: '1.12345678', notice: null });
  });

  it('rejects a change that would exceed the digit cap', async () => {
    expect(await run('9'.repeat(30), 2)).toEqual({ value: '9'.repeat(30), notice: null });
    expect(await run('9'.repeat(31), 2)).toEqual({ value: null, notice: 'too-large' });
  });
});

describe('amountInputNoticeText', () => {
  it("names the currency's limit, but not for a legacy holding with more decimals", async () => {
    const { amountInputNoticeText } = await import('./amount');
    expect(amountInputNoticeText('too-many-decimals', 'EUR', 2, 2)).toBe('EUR allows up to 2 decimals.');
    expect(amountInputNoticeText('too-many-decimals', 'EUR', 4, 2)).toBe('At most 4 decimals for this holding.');
    expect(amountInputNoticeText('too-many-decimals', 'BTC', 1)).toBe('BTC allows up to 1 decimal.');
  });
});

describe('a stock', () => {
  it('is held in parts, whatever a coin of its code has, and is called by its name', () => {
    expect(amountScale('T', 'stock', 2)).toBe(8);
    expect(defaultAssetName('AAPL', 'Apple')).toBe('Apple');
    expect(Array.from(defaultAssetName('XX', 'A very long name of a fund of funds of the whole world')).length).toBeLessThanOrEqual(40);
  });
});
