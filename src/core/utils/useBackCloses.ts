// utils/useBackCloses.ts — Back (a phone's back gesture or button, the browser's Back) closes what is open
// on top: a window, or a step of one that has a Back of its own, as its close or Back button would.
//
// Each of them has one entry in the browser's history while it is open, and the page goes back over it
// when it closes, whichever way (its button, Escape, a tap beside it, Back), and before the page is left
// or loaded again (see leave). So with nothing open the page is on its own entry: Back leaves the page as
// it always did, and Forward never opens again what was closed.
//
// An entry is added only after a tap (what opens a window or moves on a step), never on Back: a browser
// skips with its Back button the entries a page adds without a tap since its last move through the history
// (Chrome's "history manipulation intervention"), which here would be all of them, so Back would leave
// the page. Where an entry is needed again with no tap since (a step gone back to one with a Back of its
// own, Back while that is disabled), the one Back went back from is gone forward into again. After a tap
// one is added, at once, before the window is drawn: the browser keeps a picture of the page's entry as it
// leaves it (a swipe back shows it), and a move forward would leave it only once the window is drawn.
//
// (So an entry of a window closed stays ahead in the history, as entries gone back over do, until another
// is added. The browser's Forward goes into it, which opens nothing, and comes straight back. In these
// entries the browser doesn't put back where the page was scrolled: the page under a window stays where
// it is.)

import { useEffect, useRef, useState } from 'react';

interface Layer {
  close(): void;
  /** can't be left now (its Back button is disabled while it works): Back is taken back */
  blocked(): boolean;
  /** taken off by Back: what is still open there opens a layer anew */
  dropped(): void;
}

/** what is open, the last on top */
const layers: Layer[] = [];
/** opened since the last settle: React opens what is inside before what holds it, so these go on in
 *  the reverse order (a window opened straight onto a step of its own: the step on top) */
let opening: Layer[] = [];
/** a move through the history of ours is under way */
let moving = false;
/** moves through the history seen (popstate) */
let moved = 0;
/** where the browser doesn't show its entries: how deep this page's entries go from here on, as far as
 *  its own moves tell (0 once anything else adds an entry, which takes away those ahead) */
let known = 0;
/** touched or typed into since the last move through the history: an entry added now counts */
let tapped = false;
let queued = false;
/** the page is to be left (or loaded again) once its entries are gone back over */
let leaving: (() => void) | null = null;

/** (an entry's mark: how many are open there. The page's earlier loads in this tab count as its own: a
 *  browser moves to their entries as within the page, not loading it) */
interface Mark { depth: number }
const KEY = 'coldWalletLayer';
function depth(): number {
  const mark = (window.history.state as Record<string, Mark | undefined> | null)?.[KEY];
  return typeof mark?.depth === 'number' ? mark.depth : 0;
}

/** (the browser's Navigation API, where there is one: the history's entries can be seen there) */
interface NavEntry { url: string | null; sameDocument: boolean; index: number }
interface Nav { currentEntry: NavEntry | null; entries(): NavEntry[] }

/** how many entries of this page are just ahead (gone back from), to go into again rather than add one.
 *  Where the browser doesn't show its entries, as many as the page's own moves tell (`known`). */
function ahead(): number {
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  if (!nav || !here) return Math.max(0, known - depth());
  const all = nav.entries();
  let n = 0;
  for (let i = here.index + 1; i < all.length && all[i].sameDocument && all[i].url === here.url; i++) n++;
  return n;
}

/** the `n` entries just behind are this page's, moved to as within it (a browser that loads an earlier
 *  load's entries anew would load the page again: not gone back over then). Where the browser doesn't
 *  show its entries, taken as so: Chrome and Firefox both move to them within the page. */
function behindOwn(n: number): boolean {
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  if (!nav || !here) return true;
  if (here.index < n) return false;
  const all = nav.entries();
  for (let i = here.index - n; i < here.index; i++) {
    if (!all[i]?.sameDocument || all[i].url !== here.url) return false;
  }
  return true;
}

/** as many entries as layers: one added (or gone forward into) for each layer opened, one gone back over
 *  for each closed */
function settle() {
  layers.push(...opening.reverse());
  opening = [];
  if (moving || leaving) return;
  const at = depth(), open = layers.length;
  if (open > at) {
    // (after a tap: added, see the top)
    const forward = tapped && activated() ? 0 : Math.min(open - at, ahead());
    if (forward > 0) {
      moving = true;
      const seen = moved;
      window.history.go(forward);
      // (nothing there after all, the browser not moving: entries are added instead)
      setTimeout(() => {
        if (moved !== seen || !moving || leaving) return;
        moving = false;
        known = 0;
        settle();
      }, 400);
      return;
    }
    for (let d = at + 1; d <= open; d++) {
      // (the router's own state kept: it is the same page)
      ownPush({ ...(window.history.state ?? {}), [KEY]: { depth: d } });
      // (in the window's entry the scroll isn't put back: going into it later, the page under it would
      // jump to where it was then)
      window.history.scrollRestoration = 'manual';
      known = d;
    }
  } else if (open < at) {
    moving = true;
    window.history.go(open - at);
  }
}

/** a tap that the browser still counts (where it tells: not used up by a pop-up, nor too long ago) */
function activated(): boolean {
  const ua = (navigator as unknown as { userActivation?: { isActive: boolean } }).userActivation;
  return ua ? ua.isActive : true;
}

/** once, after whatever else opens or closes at the same time (a window closing as another opens) */
function soon() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; settle(); });
}

function onPop() {
  moved++;
  // (a tap before a move through the history doesn't count for entries added after it)
  tapped = false;
  if (moving) {
    moving = false;
    if (leaving) {
      // (another move of ours was under way: the page's own entry is a move further)
      const at = depth();
      if (at > 0) { moving = true; window.history.go(-at); return; }
      const then = leaving;
      leaving = null;
      then();
      return;
    }
    settle();
    return;
  }
  layers.push(...opening.reverse());
  opening = [];
  // Back (one entry, or more from the browser's list): what is on top closes, one for each entry gone
  const at = depth();
  while (layers.length > at) {
    const top = layers[layers.length - 1];
    if (top.blocked()) break;
    layers.pop();
    top.dropped();
    top.close();
  }
  // Forward onto an entry of a layer closed before, or Back over one that can't close now (or a step
  // gone back to one with a Back of its own): gone back over, or forward into again
  settle();
}

/** an entry of ours added; one added by anything else (the router) takes away those ahead */
let ownPush: (state: unknown) => void = () => undefined;
let unload = () => undefined as void;
if (typeof window !== 'undefined') {
  const push = window.history.pushState;
  let ours = false;
  ownPush = (state) => { ours = true; try { window.history.pushState(state, ''); } finally { ours = false; } };
  window.history.pushState = function (...args: Parameters<History['pushState']>) {
    if (!ours) known = 0;
    return push.apply(this, args);
  };
  window.addEventListener('popstate', onPop);
  // entries ahead taken away other than by pushState: a link within the page (#…), or the page left and
  // come back to as it was (the back-forward cache) after a page gone to from it
  const unknown = () => { known = 0; };
  const shown = (e: PageTransitionEvent) => { if (e.persisted) known = 0; };
  window.addEventListener('hashchange', unknown);
  window.addEventListener('pageshow', shown);
  const tap = () => { tapped = true; };
  for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.addEventListener(e, tap, { capture: true, passive: true });
  unload = () => {
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('hashchange', unknown);
    window.removeEventListener('pageshow', shown);
    for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.removeEventListener(e, tap, { capture: true });
    window.history.pushState = push;
  };
  // loaded again on an entry of a window (a reload while one was open): back over those entries, or
  // each would be a Back that does nothing
  if (depth() > 0 && behindOwn(depth())) soon();
}

/** Before the page is left or loaded again (`then`): back over its entries first, or each would cost a
 *  Back that only loads the page again. At once where there are none. */
export function leave(then: () => void) {
  const at = depth();
  if (at === 0 && !moving) { then(); return; }
  leaving = then;
  // (a move of ours under way goes on from where it ends, see onPop)
  if (!moving) {
    moving = true;
    window.history.go(-at);
  }
  // (should the browser not move: left all the same. A load taken back meanwhile (stay) still ends its
  // move: window.stop() doesn't stop one, in Chrome or Firefox)
  setTimeout(() => {
    if (leaving !== then) return;
    leaving = null;
    moving = false;
    then();
  }, 800);
}

/** The page isn't left after all (a load taken back): what is still open gets its entries again. */
export function stay() {
  leaving = null;
  soon();
}

/** For tests only (backTestKit): nothing open, no move under way. Never in the app: what is open would
 *  be left without its entries. */
export function forgetAllForTests() {
  layers.length = 0;
  opening = [];
  moving = false;
  queued = false;
  leaving = null;
  known = 0;
  tapped = false;
}

/** For tests only that load this module anew: this copy stops listening and leaves pushState as it was. */
export function unloadForTests() { unload(); }

/** While `close` is given, Back calls it (and nothing under it) instead of leaving the page. `blocked`:
 *  Back does nothing for now. Of two in one component, the inner one (a step of a window) is called
 *  first: what opens at once is put on top in the reverse order. */
export default function useBackCloses(close: (() => void) | null | undefined | false, blocked = false) {
  const latest = useRef({ close, blocked });
  useEffect(() => { latest.current = { close, blocked }; });
  const [opened, setOpened] = useState(0);
  const on = !!close;
  useEffect(() => {
    if (!on) return;
    const layer: Layer = {
      close: () => { const c = latest.current.close; if (c) c(); },
      blocked: () => latest.current.blocked,
      dropped: () => setOpened((n) => n + 1),
    };
    opening.push(layer);
    soon();
    return () => {
      for (const list of [opening, layers]) {
        const i = list.indexOf(layer);
        if (i >= 0) { list.splice(i, 1); soon(); }
      }
    };
  }, [on, opened]);
}
