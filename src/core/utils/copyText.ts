// utils/copyText.ts — put a text on the clipboard: true when it is there.
//
// The old way first (the text selected in a field of its own, out of sight, and copied with execCommand):
// it is done at once, within the tap, which is the only time Safari (an iPhone's in-app browsers among
// them) lets a page copy. The clipboard API only where that didn't work: it answers later, and where it is
// missing or refused (in-app browsers such as MetaMask's, pages not served over https) nothing would be
// left to try within the tap. Where neither works, false: the caller says so, and lets it be copied by hand.

export default async function copyText(text: string): Promise<boolean> {
  if (copyBySelection(text)) return true;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* refused */ }
  return false;
}

function copyBySelection(text: string): boolean {
  if (typeof document.execCommand !== 'function') return false;
  const field = document.createElement('textarea');
  field.value = text;
  // read-only: a phone shows no keyboard for it; fixed and see-through: the page doesn't move; 16px: iOS
  // doesn't zoom into a field it focuses
  field.setAttribute('readonly', '');
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none', fontSize: '16px' });
  field.style.setProperty('user-select', 'text');
  field.style.setProperty('-webkit-user-select', 'text');
  // where the keyboard was (what copied), to go back there
  const was = document.activeElement as HTMLElement | null;
  document.body.appendChild(field);
  let done = false;
  try {
    // focused, then selected: iOS copies only what is selected in the field that has the focus
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    // only what is selected is copied, and the browser says "copied" all the same where nothing is (the
    // field didn't take the focus or the selection): then the clipboard is left as it was, and the
    // clipboard API is the way
    const selected = document.activeElement === field && field.selectionStart === 0 && field.selectionEnd === text.length;
    done = selected && document.execCommand('copy');
  } catch { /* not supported */ }
  field.remove();
  if (was && was.isConnected) was.focus({ preventScroll: true });
  return done;
}
