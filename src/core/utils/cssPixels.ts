// utils/cssPixels.ts — what is measured on the screen, in the page's own pixels. On a very wide screen the
// whole page is drawn bigger (design.css, --z): there getBoundingClientRect, a pointer's clientX / clientY and
// innerWidth / innerHeight are in the screen's pixels, while clientWidth, scrollWidth and every size or place
// written into a style are in the page's. Measured with these, the two never mix.

type Measured = { getBoundingClientRect(): DOMRect };
export type Rect = Pick<DOMRect, 'x' | 'y' | 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

/** by how much the page is drawn bigger (1 where it isn't, and in a test DOM) */
export function pageZoom(): number {
  const root = document.documentElement as HTMLElement & { currentCSSZoom?: number };
  const z = root.currentCSSZoom ?? parseFloat(getComputedStyle(root).zoom);
  return z > 0 ? z : 1;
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
