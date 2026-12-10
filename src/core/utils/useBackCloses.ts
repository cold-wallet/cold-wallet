// utils/useBackCloses.ts — Back (a phone's back gesture or button, the browser's Back) closes what is open
// on top: a window, or a step of one that has a Back of its own, as its close or Back button would.
//
// Each of them adds one entry to the browser's history while it is open and takes it away again when it
// closes, whichever way (its button, Escape, a tap beside it, Back), and before the page is left or
// loaded again (see leave). So with nothing open the history holds none of them: Back leaves the page as
// it always did, and Forward never opens again what was closed.
//
// An entry is added only on a tap (what opens a window or moves on a step), never on Back: a browser
// skips with its Back button the entries a page adds without a tap since its last move through the history
// (Chrome's "history manipulation intervention"), which here would be all of them, so Back would leave
// the page. Where an entry is needed again after Back (a step gone back to one with a Back of its own,
// Back while that is disabled), the one Back went back from is gone forward into again.
//
// (So an entry of a window closed stays ahead in the history, as entries do: the browser's Forward goes
// into it, which opens nothing, and comes straight back.)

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

/** how many entries of this page are just ahead (gone back from): an entry Back went back over is gone
 *  into again rather than one added. 0 where the browser doesn't show its entries. */
function ahead(): number {
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  if (!nav || !here) return 0;
  const all = nav.entries();
  let n = 0;
  for (let i = here.index + 1; i < all.length && all[i].sameDocument && all[i].url === here.url; i++) n++;
  return n;
}

/** as many entries as layers: one added (or gone forward into) for each layer opened, one gone back over
 *  for each closed */
function settle() {
  layers.push(...opening.reverse());
  opening = [];
  if (moving || leaving) return;
  const at = depth(), open = layers.length;
  if (open > at) {
    const forward = Math.min(open - at, ahead());
    if (forward > 0) {
      moving = true;
      window.history.go(forward);
      return;
    }
    for (let d = at + 1; d <= open; d++) {
      // (the router's own state kept: it is the same page)
      window.history.pushState({ ...(window.history.state ?? {}), [KEY]: { depth: d } }, '');
    }
  } else if (open < at) {
    moving = true;
    window.history.go(open - at);
  }
}

/** once, after whatever else opens or closes at the same time (a window closing as another opens) */
function soon() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; settle(); });
}

function onPop() {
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

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onPop);
  // loaded again on an entry of a window (a reload while one was open): back over those entries, or
  // each would be a Back that does nothing
  if (depth() > 0) soon();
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
  // (should the browser not move: left all the same)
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

/** (tests: nothing open, no move under way) */
export function forgetAll() {
  layers.length = 0;
  opening = [];
  moving = false;
  queued = false;
  leaving = null;
}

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
