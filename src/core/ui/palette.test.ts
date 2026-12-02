import { applyAssetPalette, classPalette, isLight, litColor } from './palette';

const luma = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const colors = (n: number) => {
  // smallest first, so the order of the list isn't what the colours follow
  const arr = Array.from({ length: n }, (_, i) => ({ kind: 'fiat', usd: i + 1, color: '' }));
  applyAssetPalette(arr, 'emerald');
  return arr.reverse().map((a) => a.color);
};

describe('allocation colours', () => {
  it('go from the darkest for the biggest to the lightest, well short of white, for the smallest', () => {
    const ten = colors(10);
    expect(ten[0]).toBe('#0e4a38');
    expect(ten[9]).toBe('#93d9b9');
    ten.slice(1).forEach((c, i) => expect(luma(c)).toBeGreaterThan(luma(ten[i])));
  });

  it('are the darkest for a single currency', () => {
    expect(colors(1)).toEqual(['#0e4a38']);
  });

  it('are light, for dark text, only at the light end', () => {
    expect(colors(10).map(isLight)).toEqual([...Array(6).fill(false), ...Array(4).fill(true)]);
    // not a #rrggbb color: white text, as ever
    expect(isLight('var(--accent)')).toBe(false);
  });

  it('are lightened while pointed at, from the dark end only, so that none is as dark as the others dimmed', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ten = colors(10);
    ten.forEach((c) => expect(lum(litColor(c))).toBeGreaterThan(0.24));
    expect(litColor(ten[0])).not.toBe(ten[0]);
    expect(ten.slice(6).map(litColor)).toEqual(ten.slice(6));
    expect(litColor('var(--accent)')).toBe('var(--accent)');
  });

  it('paint fiat with the dark end and crypto with the middle of the scale', () => {
    expect(classPalette('emerald')).toEqual({ fiat: '#0e4a38', crypto: '#3fb985' });
  });
});
