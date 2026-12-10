// utils/useBackCloses.ts — Back (a phone's back gesture or button, the browser's Back) closes what is open
// on top: a window, or a step of one that has a Back of its own, as its close or Back button would.
//
// Each of them adds one entry to the browser's history while it is open and takes it away again when it
// closes, whichever way (its button, Escape, a tap beside it, Back). So with nothing open the history
// holds none of them: Back leaves the page as it always did, and Forward never opens again what was closed.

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
/** this page's entries, not ones a load before left in the history */
const page = Math.random().toString(36).slice(2);
/** a move through the history of ours is under way */
let moving = false;
let queued = false;

interface Mark { page: string; depth: number }
const KEY = 'coldWalletLayer';
function depth(): number {
  const mark = (window.history.state as Record<string, Mark | undefined> | null)?.[KEY];
  return mark && mark.page === page ? mark.depth : 0;
}

/** as many entries as layers: one added for each layer opened, one gone back over for each closed */
function settle() {
  layers.push(...opening.reverse());
  opening = [];
  if (moving) return;
  const at = depth(), open = layers.length;
  for (let d = at + 1; d <= open; d++) {
    // (the router's own state kept: it is the same page)
    window.history.pushState({ ...(window.history.state ?? {}), [KEY]: { page, depth: d } }, '');
  }
  if (open < at) {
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
  if (moving) { moving = false; settle(); return; }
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
  // Forward onto an entry of a layer closed before, or Back over one that can't close now: gone back
  // over, or added again
  settle();
}

if (typeof window !== 'undefined') window.addEventListener('popstate', onPop);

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
