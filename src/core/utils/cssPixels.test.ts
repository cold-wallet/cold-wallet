import { afterEach, describe, expect, it, vi } from 'vitest';
import { cssRect, pageZoom, viewHeight, viewWidth } from './cssPixels';

// the page's width on the screen and in its own pixels, as a browser drawing it `z` times bigger gives them
const drawn = (screen: number, own: number) => {
  vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ width: screen } as DOMRect);
  vi.spyOn(document.body, 'offsetWidth', 'get').mockReturnValue(own);
};

const box = (left: number, top: number, width: number, height: number) => ({
  getBoundingClientRect: () => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect,
});

describe('the page drawn bigger on a very wide screen', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('changes nothing where it is not', () => {
    expect(pageZoom()).toBe(1); // (a test DOM lays nothing out)
    drawn(1920, 1920);
    expect(pageZoom()).toBe(1);
    expect(cssRect(box(100, 50, 200, 40))).toMatchObject({ left: 100, top: 50, width: 200, height: 40, right: 300, bottom: 90 });
  });

  it('gives what is measured on the screen in the page\'s own pixels', () => {
    drawn(2560, 2048);
    expect(pageZoom()).toBe(1.25);
    expect(cssRect(box(125, 50, 250, 50))).toEqual({ x: 100, y: 40, left: 100, top: 40, width: 200, height: 40, right: 300, bottom: 80 });
    vi.stubGlobal('innerWidth', 2560);
    vi.stubGlobal('innerHeight', 1440);
    expect(viewWidth()).toBe(2048);
    expect(viewHeight()).toBe(1152);
  });

  it('measures the zoom, so a browser whose rects are in the page\'s pixels already isn\'t divided twice', () => {
    // (the style says 1.25, but what the browser measures is the page's own size)
    drawn(2048, 2048);
    expect(pageZoom()).toBe(1);
  });

  it('is exact where the page\'s own width is rounded to a whole number', () => {
    drawn(2561, 2049); // 2048.8 in the page's pixels
    expect(pageZoom()).toBe(1.25);
  });
});
