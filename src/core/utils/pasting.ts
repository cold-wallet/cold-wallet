// utils/pasting.ts — pasting with a tap, where a finger is what there is: a computer pastes with its keyboard.
import {isTouch} from "./qrCamera";

/** Whether to show a Paste button: on a touch screen, in a browser that can give what was copied. */
export const canPaste = () => isTouch() && !!navigator.clipboard?.readText;

/** Said when the browser wasn't allowed to give it, or had nothing. */
export const NOT_PASTED = 'The browser didn’t give what was copied: paste it into the field.';
