// ui/palette.ts — the allocation colors: shades of one green.

/** The scale, light to dark, in steps that look the same to the eye: equal by the mean of CIEDE2000 and the
 *  distance in OKLab. The light end is well short of white: the smallest slices shouldn't stand out the most. */
const SCALE = ['#93d9b9', '#7ad0aa', '#60c69a', '#46bb89', '#3aad7d', '#34a073', '#2e936b', '#298762', '#237b5a',
  '#1e6f51', '#196349', '#145741', '#0e4a38'];
const DARKEST = SCALE[SCALE.length - 1], MIDDLE = '#3fb985';

function hexToRgb(h: string): number[] {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}
function rgbToHex(r: number[]): string {
  return '#' + r.map((c) => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('');
}
/** The color at `t` (0..1) of a scale of evenly spaced ones. */
function mix(scale: string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (scale.length - 1);
  const i = Math.min(scale.length - 2, Math.floor(x));
  const [a, b] = [hexToRgb(scale[i]), hexToRgb(scale[i + 1])];
  return rgbToHex(a.map((c, k) => c + (b[k] - c) * (x - i)));
}

const isHex = (color: string) => /^#[0-9a-f]{6}$/i.test(color);

/** The relative luminance (WCAG) of a #rrggbb color. */
function luminance(color: string): number {
  const [r, g, b] = hexToRgb(color).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether white text on a #rrggbb color would hardly be read: its contrast is below 3:1. */
export function isLight(color: string): boolean {
  return isHex(color) && 1.05 / (luminance(color) + 0.05) < 3;
}

/** about 5:1 on the card, and 3:1 on the light slices once they are dimmed */
const LIT = 0.25;

/** A slice's color while it is pointed at: a dark one is lightened towards the middle of the scale, as the
 *  dark end is about as dark as the light one dimmed. One that is light enough stays as it is. */
export function litColor(color: string): string {
  if (!isHex(color)) return color;
  let lit = color;
  for (let t = 0.02; luminance(lit) < LIT && t <= 1; t += 0.02) lit = mix([color, MIDDLE], t);
  return lit;
}

/** Colors for the top-level class wedges (Fiat / Crypto / Stocks). */
export const CLASS_COLORS = { fiat: DARKEST, crypto: MIDDLE, stock: '#b9e6d0' };

/** a holding of this share of the total, or more, is a whole step of the scale away from the one before it */
const WHOLE_STEP = 0.01;
/** no step is longer than the scale divided by this: the second of two holdings isn't the lightest */
const LEAST_STEPS = 2;

/** The holdings' colors, given their worth in the order of the ring: along the whole scale from the dark end, the
 *  same step between any two neighbours. Those too small to be seen well take a part of a step, so that dozens
 *  of them don't use the scale up. */
export function ringColors(usd: number[]): string[] {
  const total = usd.reduce((sum, v) => sum + Math.max(0, v), 0);
  let at = 0;
  const places = usd.map((v, i) => (at += i && v > 0 ? Math.min(1, v / total / WHOLE_STEP) : 0));
  const all = Math.max(LEAST_STEPS, at);
  return places.map((x) => mix(SCALE, 1 - x / all));
}

/** The change view's ends: a gain, a loss, and none (a little lighter than the card, so a tile without a
 *  change still shows as one). */
export const HEAT = { gain: '#34d39a', loss: '#ef5e6b', none: '#1b2622' };

/** A holding's color in the change view, by its change: `t` from -1 (the biggest loss) through 0 (none) to 1
 *  (the biggest gain), the scale the same both ways (see AssetsDashboard). Taken a little towards the ends, so
 *  that a small change still shows. */
export function heatColor(t: number): string {
  if (!isFinite(t) || t === 0) return HEAT.none;
  const s = Math.min(1, Math.abs(t)) ** 0.7;
  return mix([HEAT.none, t > 0 ? HEAT.gain : HEAT.loss], s);
}
