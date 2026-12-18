import { clip, tileLine, tileText, type TileMetrics } from './treemapFit';

// 1.5px border + 4px padding each side: 11px of the tile is not room
const m: TileMetrics = { border: 1.5, pad: 4, gap: 2, labelH: 16, numH: 14 };
// 7px a character, whatever the font ("…" too)
const width = (text: string) => Array.from(text).length * 7;
const uah = { name: 'UAH fop', code: 'UAH', share: '2.7%', amount: '311,405.91' };

describe('clip', () => {
  it('keeps a text that fits whole', () => {
    expect(clip('UAH fop', 8, 49, width)).toBe('UAH fop');
  });
  it('cuts a text to its longest start that fits with "…", without a trailing space', () => {
    // 70px: 9 characters and "…"
    expect(clip('USDT Ethereum 0x4520f2…b67a8e', 8, 70, width)).toBe('USDT Ethe…');
    expect(clip('USDT Ethereum', 5, 42, width)).toBe('USDT…');
  });
  it('does not end on a separator', () => {
    // 77px: 10 characters and "…", "ETH Spot ·" of them
    expect(clip('ETH Spot · Binance', 8, 77, width)).toBe('ETH Spot…');
    expect(clip('ETH Spot · Binance', 8, 98, width)).toBe('ETH Spot · Bi…');
  });
  it('with `words`, cuts only where a word ends, never right after a separator', () => {
    // 91px: "ETH · Savin…" would fit, a piece of a word; 98px, "ETH · Savings…"
    expect(clip('ETH · Savings wallet', 4, 91, width, true)).toBeNull();
    expect(clip('ETH · Savings wallet', 4, 98, width, true)).toBe('ETH · Savings…');
    expect(clip('Cross Margin · ETH · Binance', 18, 140, width, true)).toBe('Cross Margin · ETH…');
  });
  it('gives nothing when fewer than `min` characters would stay', () => {
    expect(clip('USDT Ethereum', 8, 62, width)).toBeNull();
  });
});

describe('tileText', () => {
  it('shows the name and the amount when both fit whole', () => {
    // 10 characters = 70px of 81 room; 3 lines = 48px of 69 room
    expect(tileText(81, 80, uah, m, width)).toEqual({ label: 'UAH fop', amount: true });
  });
  it('leaves the amount out when it would be cut, and keeps the name and share', () => {
    // 69px of room: the amount needs 70
    expect(tileText(80, 80, uah, m, width)).toEqual({ label: 'UAH fop', amount: false });
  });
  it('leaves the amount out when its line would not fit in height', () => {
    // two lines take 32px, three 48: 40px of room
    expect(tileText(200, 51, uah, m, width)).toEqual({ label: 'UAH fop', amount: false });
  });
  it('takes a text even a part of a pixel too wide as not fitting: the browser would cut it', () => {
    expect(tileText(80.9, 80, uah, m, width)).toEqual({ label: 'UAH fop', amount: false });
    expect(tileText(59.9, 80, uah, m, width)?.label).toBe('UAH');
  });
  it('cuts a long name between its words; says its ticker rather than a piece of a word', () => {
    const usdt = { name: 'USDT Ethereum 0x4520f2…b67a8e', code: 'USDT', share: '23.3%', amount: '60,692.16' };
    // 81px of room: "USDT Ether…" would fit; "USDT Ethereum…" needs 98
    expect(tileText(92, 80, usdt, m, width)).toEqual({ label: 'USDT', amount: true });
    expect(tileText(109, 80, usdt, m, width)).toEqual({ label: 'USDT Ethereum…', amount: true });
    // "EUR Blac…" says no more than "EUR"
    expect(tileText(74, 80, { name: 'EUR Black card · Monobank', code: 'EUR', share: '7.5%' }, m, width)?.label).toBe('EUR');
    expect(tileText(81, 80, { name: 'EUR Black card · Monobank', code: 'EUR', share: '7.5%' }, m, width)?.label).toBe('EUR Black…');
  });
  it('says the ticker when fewer than 8 characters of the name would fit', () => {
    // 52px of room: "USD amou…" needs 63, "USD" fits
    expect(tileText(63, 80, { name: 'USD amount', code: 'USD', share: '2.9%' }, m, width))
      .toEqual({ label: 'USD', amount: false });
  });
  it('never cuts the name before the end of its currency', () => {
    // the currency ends at the 12th character: a 9-character start would cut it off
    const name = 'Savings in GBP account';
    expect(tileText(81, 80, { name, code: 'GBP', share: '1%' }, m, width)).toEqual({ label: 'GBP', amount: false });
    expect(tileText(116, 80, { name, code: 'GBP', share: '1%' }, m, width)).toEqual({ label: 'Savings in GBP…', amount: false });
  });
  it('cuts a long ticker the same way instead of saying nothing', () => {
    const meme = { name: 'HARRYPOTTEROBAMASONIC10INU', code: 'HARRYPOTTEROBAMASONIC10INU', share: '20.0%' };
    expect(tileText(92, 80, meme, m, width)).toEqual({ label: 'HARRYPOTTE…', amount: false });
  });
  it('says nothing when even the share or two lines do not fit', () => {
    expect(tileText(30, 80, uah, m, width)).toBeNull();
    expect(tileText(200, 40, uah, m, width)).toBeNull();
  });
});

describe('with the worth (the expanded treemap)', () => {
  const t = { ...uah, usd: '$7,412' };
  it('says the worth before the share where it fits whole', () => {
    // "$7,412 · 2.7%" is 13 characters = 91px
    expect(tileText(102, 80, t, m, width)).toEqual({ label: 'UAH fop', amount: true, usd: true });
    expect(tileText(101, 80, t, m, width)).toEqual({ label: 'UAH fop', amount: true, usd: false });
  });
  it('says what fits whole on the one line of a low tile', () => {
    expect(tileLine(300, 20, t, m, width)).toBe('UAH fop · 311,405.91 · $7,412 · 2.7%');
    expect(tileLine(200, 20, t, m, width)).toBe('UAH fop · $7,412 · 2.7%');
    expect(tileLine(120, 20, t, m, width)).toBe('UAH fop · 2.7%');
    expect(tileLine(35, 20, t, m, width)).toBe('UAH');
    expect(tileLine(30, 20, t, m, width)).toBeNull();
    // 21px for "UAH" and 11 around it: a part of a pixel less would cut it
    expect(tileLine(32, 20, t, m, width)).toBe('UAH');
    expect(tileLine(31.9, 20, t, m, width)).toBeNull();
    expect(tileLine(300, 18, t, m, width)).toBeNull();
  });
  it('leaves hidden amounts out of that line', () => {
    expect(tileLine(300, 20, { name: 'UAH fop', code: 'UAH', share: '2.7%' }, m, width)).toBe('UAH fop · 2.7%');
  });
});
