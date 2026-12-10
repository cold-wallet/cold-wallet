import React, { useRef } from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useHeadFit from './useHeadFit';

// jsdom lays nothing out: each element's sizes are given here, the head's width needed by the step it is at
let needed: (fit: string) => number = () => 0;
let panelSize = { w: 600, h: 300 };

let tall: (fit: string) => number = () => 0;
/** the card's height by the head's step */
let cardTall: (fit: string) => number = () => 300;
/** the top of each of the head's parts at a step (none: no parts) */
let tops: (fit: string) => number[] = () => [];

/** `ghost`: the change view's periods only measured (another view); `change`: the change view, its Heatmap
 *  button only measured; `classes`: of the head's three parts; `menu`: the History view's choice, which can be a menu */
function Panel({ dep = 0, column = false, ghost = false, change = false, classes = [], menu = false }: { dep?: number; column?: boolean; ghost?: boolean; change?: boolean; classes?: string[]; menu?: boolean }) {
  const head = useRef<HTMLDivElement | null>(null);
  useHeadFit(head, [dep]);
  return (
    <div className="panel" data-testid="panel"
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
        Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => needed(el.dataset.fit ?? '') });
        Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 200 });
        Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => tall(el.dataset.fit ?? '') });
      }} data-testid="head" style={column ? { display: 'flex', flexDirection: 'column' } : undefined}>
        {ghost && <div className="seg--ghost" />}
        {menu && <div className="kindmenu" />}
        {change && <button className="seg__heatmap" hidden />}
        {[0, 1, 2].map((i) => (
          <div key={i} className={classes[i]} ref={(el) => {
            if (!el) return;
            el.getBoundingClientRect = () => {
              const top = tops(el.parentElement?.dataset.fit ?? '')[i];
              return (top === undefined ? new DOMRect() : new DOMRect(0, top, 50, 30));
            };
            el.getClientRects = () => (tops(el.parentElement?.dataset.fit ?? '')[i] === undefined ? [] : [el.getBoundingClientRect()]) as unknown as DOMRectList;
          }} />
        ))}
      </div>
    </div>
  );
}

const sideways = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches, media: q }));

describe("Allocation's head", () => {
  afterEach(() => { vi.unstubAllGlobals(); panelSize = { w: 600, h: 300 }; tops = () => []; cardTall = () => 300; });

  it('lets go of what it needs to, a step at a time, until its line fits', () => {
    needed = (fit) => ({ '': 520, notitle: 450, 'notitle narrow': 390 } as Record<string, number>)[fit] ?? 380;
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('notitle narrow');
  });

  it('keeps all of it where it fits', () => {
    needed = () => 400;
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('');
  });

  it('goes on lines of its own, its title back, where nothing else does', () => {
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('wrap narrow icon');
  });

  it('on lines of its own, takes smaller buttons where they keep it to two lines', () => {
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    // the title and the views on one line only with smaller buttons: the periods under them
    tops = (fit) => (fit === 'wrap narrow icon' ? [0, 38, 76] : [4, 0, 38]);
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('wrap narrow icon small');
    // never on two: the smallest, without the title
    tops = () => [0, 38, 76];
    expect(render(<Panel />).getAllByTestId('head')[1].dataset.fit).toBe('wrap notitle narrow icon small tight snug');
  });

  it('on lines of its own, lets the title go rather than take a line of its own', () => {
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    // the title alone on the first line, whatever the size of the buttons; without it, the views and then the periods
    tops = (fit) => (fit.includes('notitle') ? [undefined as unknown as number, 0, 38] : [0, 38, 76]);
    expect(render(<Panel />).getByTestId('head').dataset.fit).toBe('wrap notitle narrow icon');
  });

  it('in the other views, sizes the views as the change view does beside its periods, the title in their place', () => {
    // with the periods (measured), as in the "lets go" case above; with the title, the full size would fit
    needed = (fit) => (document.querySelector('[data-measure]')
      ? ({ '': 520, notitle: 450, 'notitle narrow': 390 } as Record<string, number>)[fit] ?? 380
      : fit === '' ? 400 : 380);
    expect(render(<Panel ghost />).getByTestId('head').dataset.fit).toBe('narrow');
  });

  it('in the other views, keeps the title and the views on one line where the change view gives its periods one of their own', () => {
    needed = (fit) => (document.querySelector('[data-measure]') ? (fit.startsWith('wrap') ? 380 : 900) : fit === 'narrow icon' ? 390 : 900);
    expect(render(<Panel ghost />).getByTestId('head').dataset.fit).toBe('narrow icon');
  });

  it('in the other views, lets the title go where it would put the views on a line of their own', () => {
    // the change view: the title and its two views on one line, the periods on the next; here the title and
    // three views don't fit: the views as big, on the first line, without the title
    needed = (fit) => (document.querySelector('[data-measure]') ? (fit.startsWith('wrap') ? 380 : 900)
      : fit === 'notitle narrow icon' ? 390 : 900);
    expect(render(<Panel ghost />).getByTestId('head').dataset.fit).toBe('notitle narrow icon');
  });

  it('makes the heatmap shorter by the periods\' line of their own', () => {
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    // the title and the views on the first line, the periods 8px under them
    tops = () => [0, 38, 0];
    const { getByTestId } = render(<Panel classes={['', 'seg--periods', 'seg--views']} />);
    expect(getByTestId('head').dataset.fit).toBe('wrap narrow icon');
    expect(getByTestId('panel').style.getPropertyValue('--head-more')).toBe('38px');
  });

  it('fits again when what it holds changes', () => {
    needed = () => 400;
    const { getByTestId, rerender } = render(<Panel dep={1} />);
    expect(getByTestId('head').dataset.fit).toBe('');
    needed = (fit) => (fit === '' ? 480 : 380);
    rerender(<Panel dep={2} />);
    expect(getByTestId('head').dataset.fit).toBe('notitle');
  });

  it('in a column, keeps its title while it fits: the periods two to a row first', () => {
    // (Expand there its icon alone, whatever the step)
    tall = (fit) => ({ icon: 220, 'icon grid': 180 } as Record<string, number>)[fit] ?? 160;
    const { getByTestId } = render(<Panel column />);
    expect(getByTestId('head').dataset.fit).toBe('icon grid');
    tall = (fit) => (fit === 'icon grid bare' ? 190 : 210);
    const { getAllByTestId } = render(<Panel column />);
    expect(getAllByTestId('head')[1].dataset.fit).toBe('icon grid bare');
    tall = () => 200;
    expect(render(<Panel column />).getAllByTestId('head')[2].dataset.fit).toBe('icon');
  });

  it('keeps Expand beside the views, not alone at the start of the next line', () => {
    needed = () => 380;
    // at the full size, Expand on the next line, under the views
    tops = (fit) => (fit === '' ? [0, 0, 38] : [0, 0, 0]);
    expect(render(<Panel classes={['', 'seg--views', 'expandbtn']} />).getByTestId('head').dataset.fit).toBe('notitle');
  });

  it('on the narrowest phones, keeps Expand beside the views with less room in and between the buttons', () => {
    needed = () => 380;
    // Expand under the views at every size but the snuggest
    tops = (fit) => (fit.includes('snug') ? [0, 0, 0] : [0, 0, 38]);
    expect(render(<Panel classes={['', 'seg--views', 'expandbtn']} />).getByTestId('head').dataset.fit).toBe('notitle narrow icon small tight snug');
    // on lines of their own too: Expand beside the views, not at the start of the periods' line
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    tops = (fit) => (fit.includes('snug') ? [38, 0, 0] : [38, 0, 38]);
    expect(render(<Panel classes={['seg--periods', 'seg--views', 'expandbtn']} />).getAllByTestId('head')[1].dataset.fit).toBe('wrap notitle narrow icon small tight snug');
  });

  it('in the change view, sizes the views as the other views can keep them, with a button more', () => {
    // the change view's own head: all of it at the full size; the other views' (Heatmap's button there, no
    // periods): the views only narrower
    needed = (fit) => (document.querySelector('[data-others]') ? (fit.includes('narrow') ? 380 : 900) : 380);
    expect(render(<Panel change />).getByTestId('head').dataset.fit).toBe('notitle narrow');
    // the other views: the same size, the title in the periods' place
    needed = (fit) => (document.querySelector('[data-measure]') ? 380 : fit.includes('narrow') ? 380 : 900);
    expect(render(<Panel ghost />).getAllByTestId('head')[1].dataset.fit).toBe('narrow');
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
      cardTall = (fit) => (fit === 'notitle' ? 340 : 300);
      render(<Panel />);
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it("in the History view, has its choice as a menu where its buttons would take a line more", () => {
    // the buttons fit only on lines of their own; one button saying the choice fits on one
    needed = (fit) => (fit.includes('menu') || fit.startsWith('wrap') ? 380 : 900);
    tops = (fit) => (fit.startsWith('wrap') ? [0, 0, 38] : [0, 0, 0]);
    expect(render(<Panel menu />).getByTestId('head').dataset.fit).toBe('menu');
  });

  it("in the History view, keeps its choice's buttons where the menu would save no line", () => {
    needed = (fit) => (fit.includes('menu') || fit === 'notitle' ? 380 : 900);
    tops = () => [0, 0, 0];
    expect(render(<Panel menu />).getByTestId('head').dataset.fit).toBe('notitle');
    // two lines either way: the buttons
    needed = (fit) => (fit.startsWith('wrap') ? 380 : 900);
    tops = (fit) => (fit.startsWith('wrap') ? [0, 0, 38] : [0, 0, 0]);
    expect(render(<Panel menu />).getAllByTestId('head')[1].dataset.fit).toBe('wrap narrow icon');
  });

  it("in the History view, has its choice as a menu where its buttons would make the views smaller than elsewhere", () => {
    // the change view (measured): all of it at the full size; here the buttons fit on one line only with
    // smaller views, the menu with views as big
    // (the other views' head: all of it at the full size too)
    needed = (fit) => (document.querySelector('[data-measure], [data-others]') ? 380
      : fit.includes('menu') || fit === 'notitle narrow' ? 380 : 900);
    tops = () => [0, 0, 0];
    expect(render(<Panel ghost menu />).getByTestId('head').dataset.fit).toBe('menu');
    // the buttons with views as big: the buttons
    needed = (fit) => (document.querySelector('[data-measure], [data-others]') ? 380 : fit === 'notitle' || fit.includes('menu') ? 380 : 900);
    expect(render(<Panel ghost menu />).getAllByTestId('head')[1].dataset.fit).toBe('notitle');
  });

  it("in the History view, on lines of their own, lets the title go rather than make the views smaller", () => {
    // the change view (measured): the title and its views on one line, the periods under them; here only
    // lines of their own fit, the title and the views on one line only with smaller views
    needed = (fit) => (document.querySelector('[data-measure]') ? (fit.startsWith('wrap') ? 380 : 900)
      : fit.startsWith('wrap') ? 380 : 900);
    tops = (fit) => (document.querySelector('[data-measure]') || fit.includes('notitle') || fit.includes('small') ? [0, 0, 38] : [0, 38, 76]);
    expect(render(<Panel ghost menu />).getByTestId('head').dataset.fit).toBe('wrap notitle narrow icon');
  });

  it("in a column, has the History view's choice as a menu where its buttons don't fit", () => {
    tall = (fit) => (fit.includes('menu') ? 190 : 260);
    expect(render(<Panel column menu />).getByTestId('head').dataset.fit).toBe('icon menu');
    tall = () => 200;
    expect(render(<Panel column menu />).getAllByTestId('head')[1].dataset.fit).toBe('icon');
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
