// ui/palette.ts — allocation color logic. Default 'emerald' single-hue ramp.
export type PaletteKey = 'token' | 'emerald' | string;

/** A gradient's stops, light to dark, with their places in 0..1. */
type Stop = [color: string, at: number];

// The light end is well short of white: the smallest slices shouldn't stand out the most. The middle is nearer to that end, so that the steps between
// neighbours look about even.
const GRAD: Record<string, [Stop, Stop, Stop]> = {
  emerald: [['#93d9b9', 0], ['#3fb985', 0.3], ['#0e4a38', 1]],
};

function hexToRgb(h: string): number[] {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}
function rgbToHex(r: number[]): string {
  return '#' + r.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('');
}
/** Sample a multi-stop gradient at t in 0..1. */
export function lerpGrad(stops: Stop[], t: number): string {
  t = Math.max(0, Math.min(1, t));
  const i = Math.max(0, Math.min(stops.length - 2, stops.findIndex(([, at]) => at >= t) - 1));
  const [from, start] = stops[i];
  const [to, end] = stops[i + 1];
  const f = (t - start) / (end - start);
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return rgbToHex(a.map((c, k) => c + (b[k] - c) * f));
}

/** Whether white text on a #rrggbb color would hardly be read: its contrast is below 3:1. */
export function isLight(color: string): boolean {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return false;
  const [r, g, b] = hexToRgb(color).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) < 3;
}

/** Colors for the two top-level class wedges (Fiat / Crypto). */
export function classPalette(palette: PaletteKey): { fiat: string; crypto: string } {
  const stops = GRAD[palette];
  if (stops) return { fiat: stops[2][0], crypto: stops[1][0] };
  return { fiat: 'var(--fiat)', crypto: 'var(--accent)' };
}

/** Mutates each asset's `color` in place according to the chosen palette. */
export function applyAssetPalette<T extends { kind: string; usd: number; color: string }>(arr: T[], palette: PaletteKey): void {
  if (GRAD[palette]) {
    const stops = GRAD[palette];
    const n = arr.length;
    [...arr].sort((a, b) => b.usd - a.usd).forEach((a, i) => {
      a.color = lerpGrad(stops, n > 1 ? (n - 1 - i) / (n - 1) : 1);
    });
  }
  // 'token' palette keeps native colors
}
