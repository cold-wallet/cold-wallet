// components/dashboard/FitText.tsx — shrinks the font-size of an amount so it always fits its
// container width (down to a min). Measurement-based, so any value length — even
// millions — auto-fits. Re-fits on content change and on container resize, and when what is inside
// changes by itself: an amount rolling to its new value (RollingNumber) re-renders only itself, as it
// starts and as it lands (with a value that came meanwhile, the sum in another currency, say). A leading
// digit rolling away isn't counted: its place closes halfway through the roll, which shouldn't move
// the size. The stylesheet may make the design size smaller where there is less room (--fit-max, as on a
// short screen): again when the window's size changes, as that may be what made it so.
import React, { useLayoutEffect, useRef } from 'react';
import { cssRect } from '../../utils/cssPixels';

interface FitTextProps {
  children: React.ReactNode;
  className?: string;
  max: number; // px — the design font-size when there's room
  min: number; // px — never go smaller than this
  style?: React.CSSProperties;
}

export default function FitText({ children, className, max, min, style }: FitTextProps) {
  const ref = useRef<HTMLDivElement>(null);

  // the fit with this render's max and min, called after each render and by what is watched below
  const fit = useRef(() => undefined as void);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit.current = () => {
      const cap = parseFloat(getComputedStyle(el).getPropertyValue('--fit-max'));
      const top = cap > 0 ? Math.min(max, cap) : max;
      el.style.fontSize = top + 'px';
      const avail = el.clientWidth;
      let needed = el.scrollWidth;
      el.querySelectorAll('.roll__col--out').forEach((c) => { needed -= cssRect(c).width; });
      if (avail > 0 && needed > avail) {
        el.style.fontSize = Math.max(min, Math.floor((top * avail) / needed * 0.97)) + 'px';
      }
    };
    fit.current();
  });
  // watched once, while it is there
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const refit = () => fit.current();
    const ro = new ResizeObserver(refit);
    ro.observe(el.parentElement || el);
    // (its own font-size is an attribute: not watched, or each fit would set off another)
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(refit);
    mo?.observe(el, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', refit);
    return () => { ro.disconnect(); mo?.disconnect(); window.removeEventListener('resize', refit); };
  }, []);

  return (
    <div ref={ref} className={className} style={{ whiteSpace: 'nowrap', overflow: 'hidden', ...style }}>
      {children}
    </div>
  );
}
