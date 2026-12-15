// utils/keepTabInside.ts — Tab in a window goes round what is in it, not on to the page under it.

/** what Tab goes to (one hidden or off is skipped: it takes no focus, see below) */
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), '
  + 'textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** On Tab (or Shift+Tab) moves the focus to the next of `box`'s buttons and fields that takes it, from where it is
 *  in the box (`from`: where to go on from instead, as a field left with Escape), as the browser would: from text
 *  clicked, or one Tab doesn't stop at, on to the one after it. From outside the box (the page under it), to its
 *  first (or last). With none (all off while it works), it stays in the box. Never out of it. True when the key was
 *  taken. */
export default function keepTabInside(e: KeyboardEvent, box: HTMLElement | null, from: Element | null = document.activeElement): boolean {
  if (e.key !== 'Tab' || !box) return false;
  e.preventDefault();
  // (in the order they are on the page: not every engine gives a list of selectors so)
  const all = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((el) => !el.closest('[hidden], [inert]'))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const step = e.shiftKey ? -1 : 1;
  let at = all.indexOf(from as HTMLElement);
  if (at < 0) {
    // (between them: as if on the one before the first after it, or on that one going back; from outside the
    // box, before the first or after the last)
    const after = from && box.contains(from) ? all.findIndex((el) => !!(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) : 0;
    const next = after < 0 ? all.length : after;
    at = e.shiftKey ? (from && box.contains(from) ? next : all.length) : next - 1;
  }
  for (let k = 1; k <= all.length; k++) {
    const el = all[(((at + step * k) % all.length) + all.length) % all.length];
    el.focus();
    // (one not shown takes no focus: the next one then)
    if (document.activeElement === el) return true;
  }
  if (!box.contains(document.activeElement)) box.focus();
  return true;
}
