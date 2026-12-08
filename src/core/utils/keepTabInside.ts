// utils/keepTabInside.ts — Tab in a dialog goes round its own buttons and fields, not on to the page under it.

/** On Tab (or Shift+Tab) moves the focus to the next button or field of `box` that can take it (not a
 *  disabled one), from wherever it was (a click on the text moves it away). True when the key was taken. */
export default function keepTabInside(e: KeyboardEvent, box: HTMLElement | null): boolean {
  if (e.key !== 'Tab') return false;
  const buttons = Array.from(box?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []);
  if (!buttons.length) return false;
  const i = buttons.indexOf(document.activeElement as HTMLElement);
  const from = i < 0 && e.shiftKey ? 0 : i;
  e.preventDefault();
  buttons[(from + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
  return true;
}
