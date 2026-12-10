// components/dashboard/useHeadFit.ts — Allocation's head on one line where it has room for less than all of
// it: its title, the change view's periods, the views and Expand (see design.css, [data-fit]).
//
// What gives way first, a step at a time, until the line fits: the title, then the room inside the
// buttons, then Expand's word (its icon stays), then the buttons' size and the room around them. Where even
// that doesn't fit, the title comes back and the periods go on the next line: two lines at most where
// smaller buttons make them do (the title and the views, then the periods); where the title and the views
// don't fit on one line even so, the title goes rather than take a line of its own. The views are sized so in every
// view, by the change view's head: switching views, they neither move nor change size (in the other views
// the title goes where it would put them on a line of their own). Measured, as the widths come from
// the font and the screen: again when the panel's size changes, a font loads, or `deps` change (what
// the head holds).
// The History view's choice of what it draws stands where the periods do: as buttons, or, where those would
// make the views smaller than in the other views or take a line more than one button would, as a button
// opening a menu ("menu"; see HistoryKinds).
// In a column beside the chart, as a phone on its side has it, the same by its height: the change view's
// periods two to a row first, then no title (the column as wide as with it); the History view's choice as a
// menu where its buttons don't fit even so.
// It also says how a phone on its side lays the panel out (data-shape on it): where the panel is hardly
// wider than it is tall, the head goes above the chart, which is then bigger than beside a column, in every
// view (switching them, the buttons stay where they are).
import { type RefObject, useLayoutEffect } from 'react';

/** what is let go at each step, in the order tried ("snug", last: the narrowest phones, 280px, where Expand
 *  fits beside the views only with less room inside the buttons and between them) */
const STEPS = ['', 'notitle', 'notitle narrow', 'notitle narrow icon', 'notitle narrow icon small',
  'notitle narrow icon small tight', 'wrap narrow icon', 'wrap narrow icon small', 'wrap narrow icon small tight',
  'wrap notitle narrow icon', 'wrap notitle narrow icon small', 'wrap notitle narrow icon small tight',
  'notitle narrow icon small tight snug', 'wrap notitle narrow icon small tight snug'];
/** lines on more than this many (the last step stays where none fits on so few) */
const WRAP_LINES = 2;
/** the same in a column (Expand as wide as the column, its icon alone in any case) */
const COLUMN_STEPS = ['icon', 'icon grid', 'icon grid bare'];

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
      const column = getComputedStyle(el).flexDirection === 'column';
      // (in the History view, a button cut short to make room doesn't fit: its menu could be had instead; the
      // change view's head measured as it is everywhere else)
      const choice = !!el.querySelector('.kindmenu');
      const cut = () => choice && !('measure' in el.dataset) && !('others' in el.dataset) && [...el.querySelectorAll<HTMLElement>('.seg--views button, .seg--kinds button, .kindmenu__label > .on')]
        .some((b) => b.getClientRects().length > 0 && b.scrollWidth > b.clientWidth + 1);
      // (Expand stays beside the views, not alone at the start of the next line)
      const views = el.querySelector('.seg--views'), expand = el.querySelector('.expandbtn');
      const beside = () => {
        if (column || !views || !expand || expand.getClientRects().length === 0) return true;
        const v = views.getBoundingClientRect(), x = expand.getBoundingClientRect();
        return Math.abs((v.top + v.bottom) / 2 - (x.top + x.bottom) / 2) < v.height / 2;
      };
      // (on one line, to the fraction of a pixel: on lines of their own, a line that much too long wraps, so
      // that the two agree)
      const over = () => {
        const r = el.getBoundingClientRect();
        if (!r.width) return false;
        const right = r.right - (parseFloat(getComputedStyle(el).paddingRight) || 0);
        return [...el.children].some((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && b.right > right + 0.01; });
      };
      const fits = (step: string) => {
        el.dataset.fit = step;
        const room = column ? el.scrollHeight <= el.clientHeight + 0.5
          : el.scrollWidth <= el.clientWidth + 0.5 && (step.startsWith('wrap') || !over());
        return room && (!step.startsWith('wrap') || lines(el) <= WRAP_LINES) && beside() && !cut();
      };
      const first = (steps: string[]) => steps.find(fits) ?? steps[steps.length - 1];
      // The views keep one size and place whichever is shown: the size they have beside the change view's
      // periods, which stand in for its button there. In the other views those are only measured
      // (.seg--ghost, the button left out, and the History view's choice), and the title and the button
      // stand in their place; where the periods go on a line of their own, the title and the views stay on one.
      // That size is one the other views can keep, on one line with the title or without it (they have a
      // button more, Heatmap's, where the change view has its periods): both heads tried, in the change view
      // (its Heatmap button there only measured) and in the others, so that they agree.
      const ghost = !column && el.querySelector('.seg--ghost');
      const change = !column && !ghost && el.querySelector('.seg__heatmap[hidden]');
      const strip = (s: string) => s.split(' ').filter((w) => w !== 'notitle' && w !== 'wrap').join(' ');
      // (several steps are the same without the title and lines of their own: each tried once)
      const keeps = new Map<string, boolean>();
      const theyKeep = (t: string) => {
        const own = strip(t);
        if (!keeps.has(own)) {
          el.dataset.others = '';
          keeps.set(own, fits(own) || fits(('notitle ' + own).trim()));
          delete el.dataset.others;
        }
        return keeps.get(own);
      };
      const asChange = (t: string) => {
        if (ghost) el.dataset.measure = '';
        const ok = fits(t);
        delete el.dataset.measure;
        return ok;
      };
      let theirs = '';
      if (ghost || change) theirs = STEPS.find((t) => asChange(t) && theyKeep(t)) ?? '';
      if (ghost && !theirs) {
        el.dataset.measure = '';
        theirs = first(STEPS);
        delete el.dataset.measure;
      }
      // (a step that makes the views smaller than the change view has them)
      const kept = theirs.split(' ').filter((w) => w !== 'notitle' && w !== 'wrap');
      const smaller = (s: string) => s.split(' ').some((w) => w && !['notitle', 'wrap', 'menu', ...kept].includes(w));
      const choose = (menu: boolean) => {
        const add = (s: string) => (menu ? (s + ' menu').trim() : s);
        if (column) return first(COLUMN_STEPS.map(add));
        if (change && theirs) return theirs;
        if (!ghost) return first(STEPS.map(add));
        const own = strip(theirs);
        // Where the title and the views don't fit on one line, the title goes: the views stay on the first
        // line, where the change view has them beside its title (a second line of the title alone would
        // move them down as the views are switched).
        const untitled = ('notitle ' + own).trim();
        // (failing that, on lines of their own: the buttons no bigger than they are beside the periods; in the
        // History view as big where they can be, without the title rather than smaller)
        const words = own.split(' ').filter(Boolean);
        const later = STEPS.slice(STEPS.indexOf(theirs)).filter((s) => words.every((w) => s.split(' ').includes(w)));
        if (choice) later.sort((a, b) => Number(smaller(a)) - Number(smaller(b)));
        return [own, untitled].map(add).find(fits) ?? first(later.map(add));
      };
      let step = choose(false);
      // The History view's choice as a menu where its buttons would make the views smaller than they are in
      // the other views, or cost a line more (or don't fit at all): the buttons where they cost no more.
      if (choice) {
        const cost = (s: string) => (fits(s) ? 0 : 1000) + (ghost && smaller(s) ? 100 : 0) + (column ? 0 : lines(el));
        const menu = choose(true);
        if (cost(menu) < cost(step)) step = menu;
      }
      el.dataset.fit = step;
      // The periods on a line of their own make the head taller: the heatmap is as much shorter, so the card
      // keeps its height as the views are switched (see .treemap).
      const periods = [...el.querySelectorAll('.seg--periods, .seg--kinds, .kindmenu')].find((p) => p.getBoundingClientRect().width > 0);
      // (the first line as tall as the views or Expand beside them, whichever is taller)
      const line = Math.max(views?.getBoundingClientRect().bottom ?? -Infinity,
        expand && expand.getClientRects().length > 0 ? expand.getBoundingClientRect().bottom : -Infinity);
      const more = !column && step.startsWith('wrap') && periods && views ? periods.getBoundingClientRect().bottom - line : 0;
      if (more > 0) panel.style.setProperty('--head-more', more + 'px'); else panel.style.removeProperty('--head-more');
      if (window.scrollY !== scrolled && Math.abs(panel.getBoundingClientRect().height - before) < 0.5) window.scrollTo(window.scrollX, scrolled);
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
