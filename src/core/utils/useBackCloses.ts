// utils/useBackCloses.ts — Back (a phone's back gesture or button, the browser's Back) closes what is open
// on top: a window, or a step of one that has a Back of its own, as its close or Back button would.
// Escape does the same. A window gives its box: the keyboard goes into it as it opens, Tab goes round
// what is in it and never out to the page under it, and on closing the keyboard is back where it was.
// (What handles a key itself first, a menu or a list, takes it: Escape or Tab is then left to it. Escape in
// a field leaves the field first, what is typed in it kept: the next one closes. One press closes one: a
// key held doesn't go on closing what is under it.)
//
// Each of them has one entry in the browser's history while it is open, and the page goes back over it
// when it closes, whichever way (its button, Escape, a tap beside it, Back), and before the page is left
// or loaded again (see leave). So with nothing open the page is on its own entry: Back leaves the page as
// it always did, and Forward never opens again what was closed.
//
// An entry is added only on a tap (what opens a window or moves on a step), never on Back: a browser
// skips with its Back button the entries a page adds without a tap since its last move through the history
// (Chrome's "history manipulation intervention"), which here would be all of them, so Back would leave
// the page. Where an entry is needed again after Back (a step gone back to one with a Back of its own,
// Back while that is disabled), the one Back went back from is gone forward into again. (One is added without a
// tap as the wallet opens, and gone back over at once, see walletOpened: the next tap undoes what Chrome made of it.)
//
// (So an entry of a window closed stays ahead in the history, as entries gone back over do, and the next
// window opened goes into it. The browser's Forward goes into it too, which opens nothing, and comes
// straight back. Only into one this very page has been in: the browser loads the page anew to go into one kept
// from before it closed the tab to save memory, and a page loaded anew is a locked wallet. Those are taken
// away as soon as they can be, for the browser's Forward would go into one too (see dropAhead). In these entries
// the browser doesn't put back where the page was scrolled: the page
// under a window stays where it is.)

import { RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import keepTabInside from './keepTabInside';

interface Layer {
  close(): void;
  /** can't be left now (its Back button is disabled while it works): Back is taken back */
  blocked(): boolean;
  /** taken off by Back: what is still open there opens a layer anew */
  dropped(): void;
  /** a window's box (a step of one has none: its window's is used) */
  box(): HTMLElement | null;
}

/** what is open, the last on top */
const layers: Layer[] = [];
/** opened since the last settle: React opens what is inside before what holds it, so these go on in
 *  the reverse order (a window opened straight onto a step of its own: the step on top) */
let opening: Layer[] = [];
/** a render has been put on the page since a layer last opened: what opens now is on top of those opened
 *  before (not settled yet, where nothing waited in between, as a click right after a click) */
let committed = false;
/** a move through the history of ours is under way */
let moving = false;
/** moves through the history seen (popstate) */
let moved = 0;
/** how deep the entries this page has been in go from here on, as far as its own moves tell (0 as it is
 *  loaded, and once anything else adds an entry, which takes away those ahead) */
let known = 0;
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

/** how many entries of this page are just ahead (gone back from), to go into again rather than add one: as many
 *  as its own moves tell (`known`), and no more than the browser shows, where it does. What it shows isn't
 *  enough: Chrome shows those kept from before it closed the tab to save memory as of the same document, and
 *  loads the page anew to go into one. */
function ahead(): number {
  const own = Math.max(0, known - depth());
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  if (!nav || !here) return own;
  const all = nav.entries();
  let n = 0;
  for (let i = here.index + 1; n < own && i < all.length && all[i].sameDocument && all[i].url === here.url; i++) n++;
  return n;
}

/** the `n` entries just behind are this page's, moved to as within it (a browser that loads an earlier
 *  load's entries anew would load the page again: not gone back over then). Where the browser doesn't
 *  show its entries, taken as so: Chrome, Firefox and Safari move to them within the page. */
function behindOwn(n: number): boolean {
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  // (also where it shows fewer than there are, as WebKit does once it ended the page's process and loaded the
  // page again: it moves to them within the page)
  if (!nav || !here || here.index < n) return true;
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
    const forward = Math.min(open - at, ahead());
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
    for (let d = at + 1; d <= open; d++) addEntry(d);
  } else if (open < at) {
    moving = true;
    const seen = moved;
    window.history.go(open - at);
    // (the browser not moving: this entry is that of what is still open from now on, or the next window
    // would wait for the move for good, with no entry of its own for Back to close it by)
    setTimeout(() => {
      if (moved !== seen || !moving || leaving) return;
      moving = false;
      markAs(open);
      known = open;
      settle();
    }, 800);
  }
}

/** the entry the page is on is that of the window `d` deep from now on (0: the page's own) */
function markAs(d: number) {
  window.history.replaceState({ ...window.history.state, [KEY]: d > 0 ? { depth: d } : undefined }, '');
}

/** Entries just ahead that this very page hasn't been in, kept from before the browser closed the tab, are taken
 *  away. Chrome loads the page anew to go into one, and says nothing to the page before it does, so the browser's
 *  Forward (a swipe too) would lock an open wallet. Adding an entry takes them away, and it is gone back over at
 *  once: a Forward then stays within the page. On a tap or a character typed, most often the one that unlocks the
 *  wallet; `untouched`: without one (see walletOpened). */
function dropAhead(untouched = false) {
  const tapped = (navigator as { userActivation?: { isActive: boolean } }).userActivation;
  // (not one the browser counts, a move or a load under way: with the next one)
  if ((!untouched && tapped && !tapped.isActive) || moving || leaving || queued || loading) return;
  stopWatching();
  const nav = (window as unknown as { navigation?: Nav }).navigation;
  const here = nav?.currentEntry;
  const next = here ? nav?.entries()[here.index + 1] : undefined;
  // (an entry of another page is left there: Forward loads that page, as it should)
  if (!here || !next?.sameDocument || next.url !== here.url) return;
  // (its own ones, or a window open: the entry added for it took those ahead away)
  if (known > 0) return;
  addEntry(1);
  settle();
}
/** Another page, or this one anew, is on its way: Chrome would take that load back for a move through the history (a
 *  reload, "Exit demo" and the lock screen's update were lost so). One stopped by hand isn't told of: nothing is
 *  taken away then until the page is loaded again. */
let loading = false;
const onLoading = () => { loading = true; };
/** (after what the tap itself opens or closes) */
const dropSoon = () => { setTimeout(() => dropAhead()); };
/** Only a character typed (of a PIN, say). Enter and Space press something, which is a click then; the browser's own
 *  keys (F5, Cmd+R) load the page just after they are told of here. (A browser filling a field in may give no `key`.) */
const onTyped = (e: KeyboardEvent) => {
  if (e.key?.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) dropSoon();
};
/** The wallet has just been opened, maybe with no touch of the page: a passkey asked for by itself (scrolling isn't a
 *  tap either). */
export function walletOpened() { setTimeout(() => dropAhead(true)); }
function watchTaps() {
  window.addEventListener('click', dropSoon, true);
  window.addEventListener('keydown', onTyped, true);
  window.addEventListener('beforeunload', onLoading);
}
function stopWatching() {
  window.removeEventListener('click', dropSoon, true);
  window.removeEventListener('keydown', onTyped, true);
  window.removeEventListener('beforeunload', onLoading);
}

/** an entry for a window `d` deep, gone into */
function addEntry(d: number) {
  // (the router's own state kept: it is the same page)
  ownPush({ ...(window.history.state ?? {}), [KEY]: { depth: d } });
  // (in the window's entry the scroll isn't put back: going into it later, the page under it would
  // jump to where it was then)
  window.history.scrollRestoration = 'manual';
  known = d;
}

/** once, after whatever else opens or closes at the same time (a window closing as another opens) */
function soon() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; settle(); });
}

function onPop() {
  moved++;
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

/** what is open from the top: those opened since the last settle are on top, the inner first */
function fromTop(): Layer[] {
  return [...opening, ...layers.slice().reverse()];
}

/** inputs that take no typing */
const NOT_TYPED = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden']);
/** a field something is typed in */
function typedIn(el: Element | null): el is HTMLElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TYPED.has(el.type))
    || (el instanceof HTMLElement && el.isContentEditable);
}

/** Escape closes what is on top, as Back does; Tab stays in the window on top. Last of all, on the window: a
 *  key that something took already (a menu, a list) is left to it. */
/** a field left with Escape (the keyboard put on its window's box): Tab goes on from it */
let fieldLeft: Element | null = null;

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  const open = fromTop();
  if (!open.length) return;
  const box = open.map((l) => l.box()).find((b) => b?.isConnected) ?? null;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (e.repeat) return;
    const at = document.activeElement;
    if (typedIn(at)) {
      fieldLeft = at;
      if (box) box.focus({ preventScroll: true }); else at.blur();
      return;
    }
    if (!open[0].blocked()) open[0].close();
  } else if (e.key === 'Tab') {
    const at = document.activeElement;
    keepTabInside(e, box, at === box && fieldLeft?.isConnected && box?.contains(fieldLeft) ? fieldLeft : at);
    fieldLeft = null;
  }
}

/** where the keyboard went back to as a window closed, by its box: for a window opened from a button in it,
 *  which is gone with it (one window taking another's place) */
const openerOf = new WeakMap<Element, Element>();
/** `el`, or where one gone with a window it was in (as far as windows closed tell) went back to */
function stillThere(el: Element | null): HTMLElement | null {
  for (let i = 0; el && !el.isConnected && i < 10; i++) {
    let up: Element | null = el;
    while (up && !openerOf.has(up)) up = up.parentElement;
    el = up ? openerOf.get(up) ?? null : null;
  }
  return el?.isConnected ? el as HTMLElement : null;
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
  window.addEventListener('keydown', onKey);
  watchTaps();
  // entries ahead taken away other than by pushState: a link within the page (#…), or the page left and
  // come back to as it was (the back-forward cache) after a page gone to from it (with a
  // window open the page is on its entry still, which Back then goes back from)
  const unknown = () => { known = 0; };
  const shown = (e: PageTransitionEvent) => { if (e.persisted) { known = depth(); loading = false; } };
  window.addEventListener('hashchange', unknown);
  window.addEventListener('pageshow', shown);
  unload = () => {
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', onKey);
    stopWatching();
    window.removeEventListener('hashchange', unknown);
    window.removeEventListener('pageshow', shown);
    window.history.pushState = push;
  };
  // loaded again on an entry of a window (a reload while one was open): back over those entries, or
  // each would be a Back that does nothing. Where that would load the page once more, this one is its own
  // entry from now on: with the mark left, closing the first window opened would go back out of the page
  if (depth() > 0) {
    if (behindOwn(depth())) soon();
    else markAs(0);
  }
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
  loading = false;
  soon();
}

/** For tests only (backTestKit): nothing open, no move under way. Never in the app: what is open would
 *  be left without its entries. */
export function forgetAllForTests() {
  layers.length = 0;
  opening = [];
  committed = false;
  moving = false;
  queued = false;
  leaving = null;
  loading = false;
  known = 0;
  stopWatching();
  watchTaps();
}

/** For tests only that load this module anew: this copy stops listening and leaves pushState as it was. */
export function unloadForTests() { unload(); }

/** While `close` is given, Back and Escape call it (and nothing under it) instead of leaving the page.
 *  `blocked`: they do nothing for now. Of two in one component, the inner one (a step of a window) is
 *  called first: what opens at once is put on top in the reverse order. `box`: a window's (with
 *  tabIndex -1), which the keyboard goes into and stays in while it is open (see the head of the file). */
export default function useBackCloses(close: (() => void) | null | undefined | false, blocked = false,
                                      box?: RefObject<HTMLElement | null>) {
  const latest = useRef({ close, blocked, box });
  useEffect(() => { latest.current = { close, blocked, box }; });
  const [opened, setOpened] = useState(0);
  const on = !!close;
  // where the keyboard was as it opened (the button that opened it): taken as it renders, before what is in
  // it takes the keyboard (a field's autoFocus), and kept while it is open (React may take its effects off
  // and put them on again meanwhile, as StrictMode does: the window is still open then)
  const opener = useRef<Element | null>(null);
  const wasOn = useRef(false);
  if (box && on && !wasOn.current) opener.current = document.activeElement;
  wasOn.current = on;
  useEffect(() => {
    if (!on || !box) return;
    const el = box.current;
    // (not where what is in it took the keyboard already)
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return () => {
      const back = stillThere(opener.current);
      if (el && back) openerOf.set(el, back);
      // (not where the keyboard went on to something else since: another window, a field)
      const at = document.activeElement;
      if (back && (!at || at === document.body || !at.isConnected || !!el?.contains(at))) back.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  useLayoutEffect(() => { committed = true; });
  useEffect(() => {
    if (!on) return;
    if (committed) {
      committed = false;
      layers.push(...opening.reverse());
      opening = [];
    }
    const layer: Layer = {
      close: () => { const c = latest.current.close; if (c) c(); },
      blocked: () => latest.current.blocked,
      dropped: () => setOpened((n) => n + 1),
      box: () => latest.current.box?.current ?? null,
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
