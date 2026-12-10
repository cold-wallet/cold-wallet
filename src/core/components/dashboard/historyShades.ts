// components/dashboard/historyShades.ts — the History chart's layers told apart where their colors are next
// to one another (as the donut's holdings of one currency are): see HistoryChart and .hc-band--*.

/** a layer about as light as the one under it (by this much, of 1) is drawn darker or, where that would be
 *  as near, lighter (a light one: darker still, as lighter would be all but white); by these */
const NEAR = 0.08, SHADE = { dark: 0.8, light: 1.2, darker: 0.64 } as const;
export type Shade = keyof typeof SHADE;

/** how light a color is, 0–1 ("#rgb" or "#rrggbb"; others: unknown) */
function lightness(color: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Layers in colors next to one another (as the donut's holdings of one currency are) told apart: one about
 *  as light as the one seen under it is drawn darker, or lighter where darker would be as near. */
export function shades(layers: { key: string; seen: boolean }[], colorOf: (key: string) => string): Map<string, Shade> {
  const out = new Map<string, Shade>();
  let under: number | null = null;
  for (const l of layers) {
    if (!l.seen) continue;
    const own = lightness(colorOf(l.key));
    if (own === null) { under = null; continue; }
    let shown = own;
    if (under !== null && Math.abs(own - under) < NEAR) {
      const near = under;
      const shade: Shade = Math.abs(own * SHADE.dark - near) >= NEAR ? 'dark' : own >= 0.5 ? 'darker' : 'light';
      out.set(l.key, shade);
      shown = own * SHADE[shade];
    }
    under = shown;
  }
  return out;
}
