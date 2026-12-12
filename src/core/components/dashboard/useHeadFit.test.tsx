import React, { useRef } from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useHeadFit from './useHeadFit';

// jsdom lays nothing out: the head's width needed is given here by the step it is at, and whether it is only
// measured (the widest choice in the choice's place, no title) or as it is
let needed: (fit: string, measured: boolean) => number = () => 0;
let panelSize = { w: 600, h: 300 };
/** the card's height by the head's step */
let cardTall: (fit: string) => number = () => 300;
/** the top of each of the head's parts at a step (none: no parts) */
let tops: (fit: string, measured: boolean) => number[] = () => [];

function Panel({ dep = 0, column = false }: { dep?: number; column?: boolean }) {
  const head = useRef<HTMLDivElement | null>(null);
  const layout = useHeadFit(head, [dep]);
  return (
    <div className="panel" data-testid="panel" data-layout={layout}
      ref={(el) => {
        if (!el) return;
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => panelSize.w });
        Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => panelSize.h });
        el.getBoundingClientRect = () => new DOMRect(0, 0, panelSize.w, cardTall((el.firstElementChild as HTMLElement | null)?.dataset.fit ?? ''));
      }}>
      <div ref={(el) => {
        head.current = el;
        if (!el) return;
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 400 });
        Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => needed(el.dataset.fit ?? '', 'measure' in el.dataset) });
      }} data-testid="head" style={column ? { display: 'flex', flexDirection: 'column' } : undefined}>
        {[0, 1, 2].map((i) => (
          <div key={i} ref={(el) => {
            if (!el) return;
            const at = () => { const h = el.parentElement as HTMLElement; return tops(h.dataset.fit ?? '', 'measure' in h.dataset)[i]; };
            el.getBoundingClientRect = () => (at() === undefined ? new DOMRect() : new DOMRect(0, at(), 50, 30));
          }} />
        ))}
      </div>
    </div>
  );
}

const sideways = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches, media: q }));
/** two lines' tops on two lines, one's otherwise */
const twoLines = (fit: string) => (fit.startsWith('two') ? [0, 0, 40] : [0, 0, 0]);

describe("Allocation's head", () => {
  afterEach(() => { vi.unstubAllGlobals(); panelSize = { w: 600, h: 300 }; tops = () => []; cardTall = () => 300; });

  it('keeps all of it on one line where it fits', () => {
    needed = () => 400;
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('');
  });

  it("makes the views' buttons less roomy, a step at a time, until the line fits", () => {
    needed = (fit) => ({ '': 520, narrow: 450 } as Record<string, number>)[fit] ?? 390;
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('small');
  });

  it('goes on two lines, the views across the second, where nothing fits on one', () => {
    needed = (fit) => (fit.startsWith('two') ? 380 : 900);
    tops = twoLines;
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('two');
    // (the views' words smaller where even their own line is too short for them)
    needed = (fit) => (fit === 'two small' ? 380 : 900);
    expect(render(<Panel />).getAllByTestId('head')[1].dataset.fit).toBe('two small');
  });

  it("sizes the views by the widest choice of those offered, so that they are the same in every view", () => {
    // as it is, it would fit with the roomiest buttons; with the History view's choice in its place, not
    needed = (fit, measured) => (measured ? (fit === '' ? 420 : 380) : 300);
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('narrow');
  });

  it('has the title only where it fits beside what the view has', () => {
    needed = (fit, measured) => (measured ? 380 : 420);
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('notitle');
    needed = () => 380;
    expect(render(<Panel />).getAllByTestId('head')[1].dataset.fit).toBe('');
  });

  it('on two lines, lets the title go rather than take a line of its own', () => {
    needed = (fit) => (fit.startsWith('two') ? 380 : 900);
    tops = (fit, measured) => (!fit.startsWith('two') ? [0, 0, 0] : measured ? [0, 0, 40] : [0, 40, 80]);
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('two notitle');
  });

  it('in a column, measures nothing: it is as tall as it is', () => {
    needed = () => 900;
    const { getByTestId } = render(<Panel column />);
    expect(getByTestId('head').dataset.fit).toBe('');
    expect(getByTestId('panel').dataset.layout).toBe('column');
  });

  it('says how it stands, for what goes in the order it is seen: on one line, on two, in a column', () => {
    needed = () => 400;
    expect(render(<Panel />).getByTestId('panel').dataset.layout).toBe('row');
    needed = (fit) => (fit.startsWith('two') ? 380 : 900);
    tops = twoLines;
    expect(render(<Panel />).getAllByTestId('panel')[1].dataset.layout).toBe('two');
  });

  it('fits again when what it holds changes', () => {
    needed = () => 400;
    const { getByTestId, rerender } = render(<Panel dep={0} />);
    expect(getByTestId('head').dataset.fit).toBe('');
    needed = (fit) => (fit === '' ? 450 : 380);
    rerender(<Panel dep={1} />);
    expect(getByTestId('head').dataset.fit).toBe('narrow');
  });

  describe('the page where it was', () => {
    let y = 0;
    const scrollTo = vi.fn((_x: number, to: number) => { y = to; });
    const own = Object.getOwnPropertyDescriptor(window, 'scrollY');
    afterEach(() => {
      if (own) Object.defineProperty(window, 'scrollY', own);
      scrollTo.mockClear();
    });
    const scrolling = () => {
      y = 500;
      Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
      vi.stubGlobal('scrollTo', scrollTo);
      // each step tried, the browser keeping the page where it was, a little off each time
      needed = (fit) => { y -= 1; return fit === '' ? 480 : 380; };
    };

    it('is put back after the steps are tried, where the card is as tall as it was', () => {
      scrolling();
      render(<Panel />);
      expect(scrollTo).toHaveBeenLastCalledWith(0, 500);
      expect(y).toBe(500);
    });

    it("is left to the browser where the card's height changed", () => {
      scrolling();
      cardTall = (fit) => (fit === 'narrow' ? 340 : 300);
      render(<Panel />);
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it('on a phone on its side, goes above the donut where the panel is hardly wider than tall', () => {
    needed = () => 0;
    sideways(true);
    panelSize = { w: 330, h: 300 };
    expect(render(<Panel />).getByTestId('panel').dataset.shape).toBe('tall');
  });

  it('stays beside it where the panel is wider, or the phone upright', () => {
    needed = () => 0;
    sideways(true);
    panelSize = { w: 400, h: 300 };
    expect(render(<Panel />).getByTestId('panel').dataset.shape).toBeUndefined();
    sideways(false);
    panelSize = { w: 330, h: 300 };
    expect(render(<Panel />).getAllByTestId('panel')[1].dataset.shape).toBeUndefined();
  });
});
