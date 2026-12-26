import { CLASS_COLORS, isLight, litColor, ringColors } from './palette';

const luma = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** how different two colours look: their distance in OKLab, ×100 */
const distance = (a: string, b: string) => {
  const lab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7821217462 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return 100 * Math.hypot(...p.map((v, i) => v - q[i]));
};
const steps = (colors: string[]) => colors.slice(1).map((c, i) => distance(colors[i], c));
const colors = (n: number) => ringColors(Array(n).fill(1));

describe('allocation colours', () => {
  it('go along the ring from the darkest to the lightest, well short of white', () => {
    const ten = colors(10);
    expect(ten[0]).toBe('#0e4a38');
    expect(ten[9]).toBe('#93d9b9');
    ten.slice(1).forEach((c, i) => expect(luma(c)).toBeGreaterThan(luma(ten[i])));
  });

  it('differ as much between any two neighbours, whatever they are worth', () => {
    [colors(4), colors(9), colors(13), ringColors([56, 12, 4, 4, 9, 4, 10, 2]), ringColors([2, 1, 1, 80, 9, 7])].forEach((ring) => {
      const all = steps(ring);
      expect(Math.max(...all) / Math.min(...all)).toBeLessThan(1.25);
    });
  });

  it('leave the holdings too small to see a part of the scale only', () => {
    // thirty of them between four big ones
    const ring = ringColors([40, 30, ...Array(30).fill(0.01), 20, 10]);
    const [first, second, third, fourth] = [ring[0], ring[1], ring[32], ring[33]];
    expect(distance(second, third) / distance(first, second)).toBeLessThan(1.5);
    expect(distance(third, fourth) / distance(first, second)).toBeGreaterThan(0.8);
  });

  it('are the darkest for a single holding, and not the lightest for the second of two', () => {
    expect(colors(1)).toEqual(['#0e4a38']);
    expect(colors(2)[1]).toBe('#2e936b');
    expect(ringColors([])).toEqual([]);
    expect(ringColors([0, 0])).toEqual(['#0e4a38', '#0e4a38']);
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

  it('paint fiat with the dark end and crypto with the middle of the scale, stocks lighter than both', () => {
    expect(CLASS_COLORS).toEqual({ fiat: '#0e4a38', crypto: '#3fb985', stock: '#b9e6d0' });
  });
});
