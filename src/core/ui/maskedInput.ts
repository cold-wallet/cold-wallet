// ui/maskedInput.ts — an input whose text is hidden, and which browsers don't take for a password: they offer to save
// what is typed into a password field, whatever it says of autocomplete.
import type { InputHTMLAttributes, SyntheticEvent } from 'react';

/** Whether the browser can hide an input's text with CSS (all of today's can). */
const cssMasks = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');

const stop = (e: SyntheticEvent) => e.preventDefault();

/** An input's attributes while its text is hidden: with CSS where the browser can, as a password field elsewhere.
 *  As from a password field, the text can't be copied or dragged out. A screen reader does read it, so a saved key isn't
 *  put there until it is unlocked (see IntegrationForm). */
export function maskedInput(hidden: boolean): InputHTMLAttributes<HTMLInputElement> {
  if (!hidden) return { type: 'text' };
  return { type: cssMasks() ? 'text' : 'password', className: 'is-masked', onCopy: stop, onCut: stop, onDragStart: stop };
}
