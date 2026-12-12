// components/dashboard/useHeadFit.ts — how Allocation's head stands in the room it has: its title, the
// view's own choice (the heatmap's period, what the History view draws: ChoiceMenu), the views and Expand
// (see design.css, [data-fit]).
//
// On one line where they fit: the views and Expand at the right, the choice at the left, the title before
// it. The views' buttons as roomy as fit ("narrow", "small" less so); where none of that fits, on two lines
// ("two"): the title, the choice and Expand on the first, the views across the second ("two small", their
// words smaller, for the narrowest phones). That much is one for every view: measured with the widest
// choice of those offered in each (ChoiceGhost, in the choice's place), so that switching views the views
// neither move nor change size. The title then where it fits beside what this view has ("notitle" where
// not). Measured, as the widths come from the font and the screen: again when the panel's size changes, a
// font loads, or `deps` change (what the head holds).
// In a column beside the chart, as a phone on its side has it, nothing to choose: no title, Expand at the
// top, the choice and the views at the bottom (design.css).
// It also says how a phone on its side lays the panel out (data-shape on it): where the panel is hardly
// wider than it is tall, the head goes above the chart, which is then bigger than beside a column, in every
// view (switching them, the buttons stay where they are).
// What it gives back says how the head stands (HeadLayout), for what goes in the order it is seen.
import { type RefObject, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** the views' buttons smaller at each step, in the order tried */
const STEPS = ['', 'narrow', 'small', 'two', 'two small'];

/** a phone on its side: the head stands in a column beside the chart (see design.css) */
const SIDE = '(min-width: 561px) and (max-width: 980px) and (max-height: 560px) and (orientation: landscape)';
/** the panel no wider than this many times its height: the head goes above the donut */
const TALL = 1.1;

/** how many lines the head's parts stand on */
function lines(head: HTMLElement): number {
  const parts = [...head.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
  let n = 0, bottom = -Infinity;
  for (const r of parts) {
    if (r.top >= bottom - 1) { n++; bottom = r.bottom; } else bottom = Math.max(bottom, r.bottom);
  }
  return n;
}

/** on one line; on two (the views across the second); in a column beside the chart */
export type HeadLayout = 'row' | 'two' | 'column';

export default function useHeadFit(head: RefObject<HTMLElement | null>, deps: unknown[]): HeadLayout {
  const [layout, setLayout] = useState<HeadLayout>('row');
  useLayoutEffect(() => {
    const el = head.current;
    const panel = el?.parentElement;
    if (!el || !panel) return;
    // (`now`: measured again as the panel's size or the font changed, the order it is read in put right in the
    // same frame as the head's new fit, not one later with the parts out of place)
    const fit = (now = false) => {
      const lay = (l: HeadLayout) => (now ? flushSync(() => setLayout(l)) : setLayout(l));
      // (trying the steps moves what is under the head up and down: the browser keeps the page where it was
      // by scrolling it, a little off each time; where the card ends as tall as it was, the page is put back
      // where it was; where it doesn't, the browser's keeping of the page is the right one)
      const scrolled = window.scrollY;
      const before = panel.getBoundingClientRect().height;
      const p = getComputedStyle(panel);
      const w = panel.clientWidth - (parseFloat(p.paddingLeft) || 0) - (parseFloat(p.paddingRight) || 0);
      const h = panel.clientHeight - (parseFloat(p.paddingTop) || 0) - (parseFloat(p.paddingBottom) || 0);
      const tall = typeof matchMedia === 'function' && matchMedia(SIDE).matches && w > 0 && w <= TALL * h;
      if (tall) panel.dataset.shape = 'tall'; else delete panel.dataset.shape;
      el.dataset.fit = '';
      if (getComputedStyle(el).flexDirection === 'column') { lay('column'); return; }
      // (on one line, to the fraction of a pixel: none of its parts past its end; on two, no more than two)
      const fits = (step: string) => {
        el.dataset.fit = step;
        if (el.scrollWidth > el.clientWidth + 0.5) return false;
        if (step.startsWith('two')) return lines(el) <= 2;
        const r = el.getBoundingClientRect();
        const end = r.right - (parseFloat(getComputedStyle(el).paddingRight) || 0);
        return !r.width || [...el.children].every((c) => { const b = c.getBoundingClientRect(); return !b.width || b.right <= end + 0.01; });
      };
      el.dataset.measure = '';
      const step = STEPS.find(fits) ?? STEPS[STEPS.length - 1];
      delete el.dataset.measure;
      if (!fits(step)) el.dataset.fit = (step + ' notitle').trim();
      lay(step.startsWith('two') ? 'two' : 'row');
      if (window.scrollY !== scrolled && Math.abs(panel.getBoundingClientRect().height - before) < 0.5) window.scrollTo(window.scrollX, scrolled);
    };
    fit();
    const again = () => fit(true);
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', again);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
    ro?.observe(panel);
    return () => { fonts?.removeEventListener?.('loadingdone', again); ro?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return layout;
}
