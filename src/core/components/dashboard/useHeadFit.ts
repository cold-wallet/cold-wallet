// components/dashboard/useHeadFit.ts — Allocation's head on one line where it has room for less than all of
// it: its title, the change view's periods, the views and Expand (see design.css, [data-fit]).
//
// What gives way first, a step at a time, until the line fits: the title, then the room inside the
// buttons, then Expand's word (its icon stays), then the buttons' size and the room around them. Where even
// that doesn't fit, the title comes back and the buttons go on lines of their own. Measured, as the widths come from
// the font and the screen: again when the panel's size changes, a font loads, or `deps` change (what
// the head holds).
// It also says how a phone on its side lays the donut out (data-shape on the panel): where the panel is
// hardly wider than it is tall, the head goes above the donut, which is then bigger than beside a column.
import { type RefObject, useLayoutEffect } from 'react';

/** what is let go at each step, in the order tried */
const STEPS = ['', 'notitle', 'notitle narrow', 'notitle narrow icon', 'notitle narrow icon small',
  'notitle narrow icon small tight', 'wrap narrow icon'];

/** a phone on its side: the head stands in a column beside the chart (see design.css) */
const SIDE = '(min-width: 561px) and (max-width: 980px) and (max-height: 560px) and (orientation: landscape)';
/** the panel no wider than this many times its height: the head goes above the donut */
const TALL = 1.1;

export default function useHeadFit(head: RefObject<HTMLElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    const el = head.current;
    const panel = el?.parentElement;
    if (!el || !panel) return;
    const fit = () => {
      const p = getComputedStyle(panel);
      const w = panel.clientWidth - (parseFloat(p.paddingLeft) || 0) - (parseFloat(p.paddingRight) || 0);
      const h = panel.clientHeight - (parseFloat(p.paddingTop) || 0) - (parseFloat(p.paddingBottom) || 0);
      const tall = typeof matchMedia === 'function' && matchMedia(SIDE).matches && w > 0 && w <= TALL * h;
      if (tall) panel.dataset.shape = 'tall'; else delete panel.dataset.shape;
      el.dataset.fit = '';
      // (in a column, as a phone on its side has it, the head has its own room)
      if (getComputedStyle(el).flexDirection === 'column') return;
      for (const step of STEPS) {
        el.dataset.fit = step;
        if (el.scrollWidth <= el.clientWidth + 0.5) break;
      }
    };
    fit();
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', fit);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(panel);
    return () => { fonts?.removeEventListener?.('loadingdone', fit); ro?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
