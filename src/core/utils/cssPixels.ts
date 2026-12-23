// utils/cssPixels.ts — what is measured on the screen, in the page's own pixels. On a very wide screen the
// whole page is drawn bigger (design.css, --z): there getBoundingClientRect, a pointer's clientX / clientY and
// innerWidth / innerHeight are in the screen's pixels, while clientWidth, scrollWidth and every size or place
// written into a style are in the page's. Measured with these, the two never mix.

type Measured = { getBoundingClientRect(): DOMRect };
export type Rect = Pick<DOMRect, 'x' | 'y' | 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

/** by how much the page is drawn bigger (1 where it isn't, and in a test DOM): measured, not read from the
 *  style, as the page's width on the screen over its width in its own pixels, so whatever a browser's zoom
 *  does to getBoundingClientRect, the two are put in step (the page is drawn 1.25, 1.5 or 1.75 times bigger:
 *  to the hundredth, as offsetWidth is a whole number) */
export function pageZoom(): number {
  const body = document.body;
  if (!body) return 1;
  const drawn = body.getBoundingClientRect().width, own = body.offsetWidth;
  return drawn > 0 && own > 0 ? Math.round((drawn / own) * 100) / 100 : 1;
}

/** where it is drawn and how big, in the page's pixels */
export function cssRect(el: Measured): Rect {
  const r = el.getBoundingClientRect();
  const z = pageZoom();
  if (z === 1) return r;
  const [left, top, width, height] = [r.left / z, r.top / z, r.width / z, r.height / z];
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
}

/** the screen's width and height, in the page's pixels */
export const viewWidth = (): number => window.innerWidth / pageZoom();
export const viewHeight = (): number => window.innerHeight / pageZoom();
