// components/dashboard/useHeadFit.ts — Allocation's head on one line where it has room for less than all of
// it: its title, the change view's periods, the views and Expand (see design.css, [data-fit]).
//
// What gives way first, a step at a time, until the line fits: the title, then the room inside the
// buttons, then Expand's word (its icon stays), then the buttons' size and the room around them. Where even
// that doesn't fit, the title comes back and the periods go on the next line: two lines at most where
// smaller buttons make them do (the title and the views, then the periods). The views are sized so in every
// view, by the change view's head: switching views, they neither move nor change size (in the other views
// the title goes where it would put them on a line of their own). Measured, as the widths come from
// the font and the screen: again when the panel's size changes, a font loads, or `deps` change (what
// the head holds).
// In a column beside the chart, as a phone on its side has it, the same by its height: the change view's
// periods two to a row first, then no title (the column as wide as with it).
// It also says how a phone on its side lays the panel out (data-shape on it): where the panel is hardly
// wider than it is tall, the head goes above the chart, which is then bigger than beside a column, in every
// view (switching them, the buttons stay where they are).
import { type RefObject, useLayoutEffect } from 'react';

/** what is let go at each step, in the order tried */
const STEPS = ['', 'notitle', 'notitle narrow', 'notitle narrow icon', 'notitle narrow icon small',
  'notitle narrow icon small tight', 'wrap narrow icon', 'wrap narrow icon small', 'wrap narrow icon small tight'];
/** lines on more than this many (the last step stays where none fits on so few) */
const WRAP_LINES = 2;
/** the same in a column */
const COLUMN_STEPS = ['', 'grid', 'grid bare'];

/** a phone on its side: the head stands in a column beside the chart (see design.css) */
const SIDE = '(min-width: 561px) and (max-width: 980px) and (max-height: 560px) and (orientation: landscape)';
/** the panel no wider than this many times its height: the head goes above the donut */
const TALL = 1.1;

/** how many lines the head's parts stand on (those of a part laid out as its own: display: contents) */
function lines(head: HTMLElement): number {
  const parts = [...head.children].flatMap((c) => (getComputedStyle(c).display === 'contents' ? [...c.children] : [c]))
    .map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0).sort((a, b) => a.top - b.top);
  let n = 0, bottom = -Infinity;
  for (const r of parts) {
    if (r.top >= bottom - 1) { n++; bottom = r.bottom; } else bottom = Math.max(bottom, r.bottom);
  }
  return n;
}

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
      const column = getComputedStyle(el).flexDirection === 'column';
      const fits = (step: string) => {
        el.dataset.fit = step;
        const room = column ? el.scrollHeight <= el.clientHeight + 0.5 : el.scrollWidth <= el.clientWidth + 0.5;
        return room && (!step.startsWith('wrap') || lines(el) <= WRAP_LINES);
      };
      const first = (steps: string[]) => steps.find(fits) ?? steps[steps.length - 1];
      // The views keep one size and place whichever is shown: the size they have beside the change view's
      // periods, which stand in for its button there. In the other views those are only measured
      // (.seg--ghost, the button left out), and the title and the button stand in their place; where the
      // periods go on a line of their own, the title and the views stay on one.
      const ghost = !column && el.querySelector('.seg--ghost');
      let step: string;
      if (ghost) {
        el.dataset.measure = '';
        const theirs = first(STEPS);
        delete el.dataset.measure;
        const own = theirs.split(' ').filter((w) => w !== 'notitle' && w !== 'wrap').join(' ');
        // Where the title and the views don't fit on one line, the title goes: the views stay on the first
        // line, where the change view has them beside its title (a second line of the title alone would
        // move them down as the views are switched).
        const untitled = ('notitle ' + own).trim();
        step = [own, untitled].find(fits) ?? first(STEPS.slice(STEPS.indexOf(theirs)));
      } else step = first(column ? COLUMN_STEPS : STEPS);
      el.dataset.fit = step;
      // The periods on a line of their own make the head taller: the heatmap is as much shorter, so the card
      // keeps its height as the views are switched (see .treemap).
      const periods = el.querySelector('.seg--periods'), views = el.querySelector('.seg--views');
      const more = !column && step.startsWith('wrap') && periods && views
        ? periods.getBoundingClientRect().bottom - views.getBoundingClientRect().bottom : 0;
      if (more > 0) panel.style.setProperty('--head-more', more + 'px'); else panel.style.removeProperty('--head-more');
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
