// utils/keepTabInside.ts — Tab in a window goes round what is in it, not on to the page under it.

/** what Tab goes to (one hidden or off is skipped: it takes no focus, see below) */
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), '
  + 'textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** On Tab (or Shift+Tab) moves the focus to the next of `box`'s buttons and fields that takes it, from wherever it
 *  was (a click on the text moves it away); with none (all off while it works), it stays in the box. Never out of
 *  it. True when the key was taken. */
export default function keepTabInside(e: KeyboardEvent, box: HTMLElement | null): boolean {
  if (e.key !== 'Tab' || !box) return false;
  e.preventDefault();
  // (in the order they are on the page: not every engine gives a list of selectors so)
  const all = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((el) => !el.closest('[hidden], [inert]'))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const at = all.indexOf(document.activeElement as HTMLElement);
  const step = e.shiftKey ? -1 : 1;
  // (from none of them: the first, or the last going back)
  const from = at < 0 ? (e.shiftKey ? all.length : -1) : at;
  for (let k = 1; k <= all.length; k++) {
    const el = all[(((from + step * k) % all.length) + all.length) % all.length];
    el.focus();
    // (one not shown takes no focus: the next one then)
    if (document.activeElement === el) return true;
  }
  if (!box.contains(document.activeElement)) box.focus();
  return true;
}
