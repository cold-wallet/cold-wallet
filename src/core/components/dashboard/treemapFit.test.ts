import { tileText, type TileMetrics } from './treemapFit';

// 1.5px border + 4px padding each side: 11px of the tile is not room
const m: TileMetrics = { border: 1.5, pad: 4, gap: 2, labelH: 16, numH: 14 };
// 7px a character, whatever the font
const width = (text: string) => text.length * 7;
const texts = { label: 'UAH', share: '2.7%', amount: '311,405.91' };

describe('tileText', () => {
  it('shows the amount when it fits whole', () => {
    // 10 characters = 70px of 81 room; 3 lines = 48px of 69 room
    expect(tileText(81, 80, texts, m, width)).toBe('amount');
  });
  it('leaves the amount out when it would be cut, and keeps the ticker and share', () => {
    // 69px of room: the amount needs 70
    expect(tileText(80, 80, texts, m, width)).toBe('label');
  });
  it('leaves the amount out when its line would not fit in height', () => {
    // two lines take 32px, three 48: 40px of room
    expect(tileText(200, 51, texts, m, width)).toBe('label');
  });
  it('says nothing when the ticker and share do not fit', () => {
    expect(tileText(30, 80, texts, m, width)).toBe('none');
    expect(tileText(200, 40, texts, m, width)).toBe('none');
  });
  it('shows no amount when there is none to show', () => {
    expect(tileText(400, 400, { label: 'UAH', share: '2.7%' }, m, width)).toBe('label');
  });
});
