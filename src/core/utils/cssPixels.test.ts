import { afterEach, describe, expect, it, vi } from 'vitest';
import { cssRect, pageZoom, viewHeight, viewWidth } from './cssPixels';

const zoomed = (z: number | undefined) =>
  Object.defineProperty(document.documentElement, 'currentCSSZoom', { value: z, configurable: true });

const box = (left: number, top: number, width: number, height: number) => ({
  getBoundingClientRect: () => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect,
});

describe('the page drawn bigger on a very wide screen', () => {
  afterEach(() => { zoomed(undefined); vi.unstubAllGlobals(); });

  it('changes nothing where it is not', () => {
    expect(pageZoom()).toBe(1);
    expect(cssRect(box(100, 50, 200, 40))).toMatchObject({ left: 100, top: 50, width: 200, height: 40, right: 300, bottom: 90 });
  });

  it('gives what is measured on the screen in the page\'s own pixels', () => {
    zoomed(1.25);
    expect(pageZoom()).toBe(1.25);
    expect(cssRect(box(125, 50, 250, 50))).toEqual({ x: 100, y: 40, left: 100, top: 40, width: 200, height: 40, right: 300, bottom: 80 });
    vi.stubGlobal('innerWidth', 2560);
    vi.stubGlobal('innerHeight', 1440);
    expect(viewWidth()).toBe(2048);
    expect(viewHeight()).toBe(1152);
  });

  it('reads the zoom from the style where the browser has no currentCSSZoom', () => {
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => (el === document.documentElement ? ({ zoom: '1.5' } as CSSStyleDeclaration) : real(el)));
    expect(pageZoom()).toBe(1.5);
    vi.restoreAllMocks();
  });
});
