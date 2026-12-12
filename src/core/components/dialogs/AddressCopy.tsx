// components/dialogs/AddressCopy.tsx — an address in a row of MetaMask's settings: as much of it as fits,
// cut in the middle where it doesn't (its end, last 6, always seen), and a tap copies the whole of it.
//
// Where it is a little too wide, the font is made a little smaller rather than cut: "…" in place of a
// character or two hides next to nothing and says the address isn't whole. So a cut always hides several.
// (The font is monospaced: every character is as wide, so what fits is counted from one measure.)
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import copyText from '../../utils/copyText';
import { type Fit, TAIL, fitAddress } from '../../ui/fitAddress';

/** the width of `text` in the element's font, or null where it can't be measured */
function textWidth(text: string, el: HTMLElement, size: number): number | null {
  const style = getComputedStyle(el);
  let canvas: HTMLCanvasElement | null = null;
  try { canvas = document.createElement('canvas'); } catch { return null; }
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext('2d'); } catch { return null; }
  if (!ctx) return null;
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
  return ctx.measureText(text).width;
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
  const baseSize = useRef<number | null>(null);
  // until measured: cut as it always was, so nothing is wider than the row meanwhile
  const [fit, setFit] = useState<Fit>({ head: 14 });

  useLayoutEffect(() => {
    const el = box.current;
    const button = row.current;
    if (!el || !button) return;
    const measure = () => {
      // the button's width, less the copy mark's beside the address where there is one (a pointer), and a
      // pixel to spare: what is measured and what is drawn round apart
      const markWidth = mark.current?.offsetWidth ? mark.current.offsetWidth + 6 : 0;
      const room = button.clientWidth - markWidth - 1;
      if (room <= 0) return; // not laid out (hidden): measured when it is
      if (baseSize.current === null) baseSize.current = parseFloat(getComputedStyle(el).fontSize) || 13;
      const full = textWidth(address, el, baseSize.current);
      if (full === null) return;
      let next = fitAddress(address.length, full, room);
      // "…" is one character wide in the font as a rule; where it is drawn from another font, a little less
      // of the start, so the end is never cut off
      if ('head' in next) {
        let head = next.head;
        const cut = (h: number) => textWidth(`${address.slice(0, h)}…${address.slice(-TAIL)}`, el, baseSize.current as number) ?? 0;
        while (head > 4 && cut(head) > room) head--;
        next = { head };
      }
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
  }, [address]);

  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const reset = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(reset.current), []);
  async function copy() {
    clearTimeout(reset.current);
    const done = await copyText(address);
    setCopied(done ? 'yes' : 'failed');
    reset.current = setTimeout(() => setCopied(null), 1600);
  }

  const text = 'head' in fit ? `${address.slice(0, fit.head)}…${address.slice(-TAIL)}` : address;
  const size = 'scale' in fit && fit.scale < 1 && baseSize.current ? `${(baseSize.current * fit.scale).toFixed(2)}px` : undefined;
  return (
    <button ref={row} className={'addr-copy' + (copied ? ' ' + copied : '')} onClick={copy} title={'Copy ' + address}
            aria-label={'Copy address ' + address}>
      {/* (kept in its place while it is said what happened: the row stays as it is) */}
      <code ref={box} style={size ? { fontSize: size } : undefined} aria-hidden={copied ? true : undefined}>{text}</code>
      {copied && (
        <span className="addr-copy__said" role="status">{copied === 'yes' ? '✓ Copied' : 'Couldn’t copy'}</span>
      )}
      <span className="addr-copy__ico" ref={mark}><CopyIcon /></span>
    </button>
  );
}
