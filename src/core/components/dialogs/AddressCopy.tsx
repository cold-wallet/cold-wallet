// components/dialogs/AddressCopy.tsx — an address in a row of Settings (Addresses, MetaMask's): as much of it as fits,
// cut in the middle where it doesn't (its end, last 6, always seen), and a tap copies the whole of it.
//
// Where it is a little too wide, the font is made a little smaller rather than cut: "…" in place of a
// character or two hides next to nothing and says the address isn't whole. So a cut always hides several
// (see fitAddress). Where it can't be copied, the whole address shows instead, selected, to copy by hand.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import copyText from '../../utils/copyText';
import { type Fit, cutAddress, fitText } from '../../ui/fitAddress';

/** the width of a text in the element's font at `size` px, or null where it can't be measured */
function measurer(el: HTMLElement, size: number): ((text: string) => number) | null {
  const style = getComputedStyle(el);
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = document.createElement('canvas').getContext('2d'); } catch { return null; }
  if (!ctx) return null;
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
  const c = ctx;
  return (text) => c.measureText(text).width;
}

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" />
  </svg>
);

export default function AddressCopy({ address }: { address: string }) {
  const box = useRef<HTMLElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const whole = useRef<HTMLElement>(null);
  const baseSize = useRef<number | null>(null);
  // until measured: cut as it always was, so nothing is wider than the row meanwhile
  const [fit, setFit] = useState<Fit>({ head: 14 });
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const byHand = copied === 'failed';

  useLayoutEffect(() => {
    const el = box.current;
    const button = row.current;
    if (!el || !button) return; // (to be copied by hand meanwhile: measured again when it is back)
    const measure = () => {
      // the button's width, less the copy mark's beside the address where there is one (a pointer), and a
      // pixel to spare: what is measured and what is drawn round apart
      const markWidth = mark.current?.offsetWidth ? mark.current.offsetWidth + 6 : 0;
      const room = button.clientWidth - markWidth - 1;
      if (room <= 0) return; // not laid out (hidden): measured when it is
      if (baseSize.current === null) baseSize.current = parseFloat(getComputedStyle(el).fontSize) || 13;
      const width = measurer(el, baseSize.current);
      if (!width) return;
      const next = fitText(address, width, room);
      setFit((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    measure();
    // again when the row is wider or narrower (a phone turned, the window resized) and once the font is in
    const seen = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    seen?.observe(button);
    let current = true;
    void document.fonts?.ready.then(() => { if (current) measure(); });
    // and when a pointer comes or goes (a mouse to a tablet): the copy mark shows, or not, beside it
    const pointer = typeof window.matchMedia === 'function' ? window.matchMedia('(hover: hover)') : null;
    pointer?.addEventListener?.('change', measure);
    return () => { current = false; seen?.disconnect(); pointer?.removeEventListener?.('change', measure); };
  }, [address, byHand]);

  // nothing is said or set once the row is gone (a copy still answering when Settings was closed)
  const alive = useRef(true);
  const reset = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(reset.current); };
  }, []);
  // copied again while "Copied" shows: it is taken away for a moment and said again, or a screen reader,
  // seeing nothing change, wouldn't say it (and the eye sees it was done again)
  const [again, setAgain] = useState(false);
  const shown = useRef(copied);
  shown.current = copied;
  const blink = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(blink.current), []);
  async function copy() {
    clearTimeout(reset.current);
    const was = shown.current;
    const done = await copyText(address);
    if (!alive.current) return;
    setCopied(done ? 'yes' : 'failed');
    if (!done) return;
    if (was === 'yes') {
      clearTimeout(blink.current);
      setAgain(true);
      blink.current = setTimeout(() => { if (alive.current) setAgain(false); }, 150);
    }
    reset.current = setTimeout(() => { if (alive.current) setCopied(null); }, 1600);
  }

  // not copied: the whole address, selected (where the browser allows it), with the keyboard on it, until
  // a tap or a press elsewhere, or the keyboard goes elsewhere on the page (not another window or app
  // taken meanwhile: the page then loses the focus too, and the address is still here on coming back)
  useEffect(() => {
    const el = whole.current;
    if (!byHand || !el) return;
    el.focus({ preventScroll: true });
    window.getSelection()?.selectAllChildren(el);
    const away = (e: Event) => { if (!el.contains(e.target as Node)) setCopied(null); };
    const left = () => { if (document.hasFocus()) setCopied(null); };
    document.addEventListener('pointerdown', away, true);
    el.addEventListener('blur', left);
    return () => { document.removeEventListener('pointerdown', away, true); el.removeEventListener('blur', left); };
  }, [byHand]);

  const text = 'head' in fit ? cutAddress(address, fit.head) : address;
  const size = 'scale' in fit && fit.scale < 1 && baseSize.current ? `${(baseSize.current * fit.scale).toFixed(2)}px` : undefined;
  return (
    <div className={'addr-copy' + (copied ? ' ' + copied : '')}>
      {byHand ? (
        <code ref={whole} className="addr-copy__whole" tabIndex={-1}>{address}</code>
      ) : (
        <button ref={row} className="addr-copy__btn" onClick={copy} title={'Copy ' + address}
                aria-label={'Copy address ' + address}>
          {/* (kept in its place while "Copied" shows: the row stays as it is) */}
          <code ref={box} style={size ? { fontSize: size } : undefined} aria-hidden={copied ? true : undefined}>{text}</code>
          <span className="addr-copy__ico" ref={mark}><CopyIcon /></span>
        </button>
      )}
      {/* there from the start, so what is put in it is read out */}
      <span className="addr-copy__said" role="status">
        {copied === 'yes' ? (again ? '' : '✓ Copied') : byHand ? 'Couldn’t copy: select it and copy' : ''}
      </span>
    </div>
  );
}
