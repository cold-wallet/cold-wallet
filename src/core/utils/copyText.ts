// utils/copyText.ts — put a text on the clipboard: true when it is there.
//
// The clipboard API is missing or refused in some places (in-app browsers such as MetaMask's, pages not
// served over https), so the text is then copied the old way: selected in a field of its own, out of
// sight, and copied (execCommand). Where neither works, false: the caller says it wasn't copied.

export default async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* refused: the old way */ }
  return copyBySelection(text);
}

function copyBySelection(text: string): boolean {
  const field = document.createElement('textarea');
  field.value = text;
  // read-only: a phone shows no keyboard for it; fixed and see-through: the page doesn't move
  field.setAttribute('readonly', '');
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none', userSelect: 'text' });
  // where the keyboard was (the button that copied), to go back there
  const was = document.activeElement as HTMLElement | null;
  document.body.appendChild(field);
  let done = false;
  try {
    field.select();
    field.setSelectionRange(0, text.length); // (iOS selects only this way)
    done = typeof document.execCommand === 'function' && document.execCommand('copy');
  } catch { /* not supported */ }
  field.remove();
  if (was && was.isConnected) was.focus();
  return done;
}
