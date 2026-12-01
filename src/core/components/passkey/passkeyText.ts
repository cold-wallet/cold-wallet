// components/passkey/passkeyText.ts — what to say when a passkey didn't work.
import { PasskeyCancelledError, PasskeyExistsError, PasskeyPrfUnsupportedError, PasskeyUnavailableError } from '../../services/passkey';
import { NewerFormatError } from '../../services/PinVault';
import { NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PasskeyNotSavedError } from '../../services/UserDataService';

/** What a new passkey is, for the screens that make one. */
export const NEW_PASSKEY_TEXT = 'Your device asks for Face ID, Touch ID, a fingerprint or its screen lock, and keeps the passkey in its password manager (for example iCloud Keychain or Google Password Manager). It works only on this site.';

export const PASSKEY_WAITING = 'Waiting for your passkey…';
export const PASSKEY_WRONG = "This passkey doesn't open this wallet.";

/** The browser's own name for how its passkey prompt failed (e.g. NotReadableError), shown after the
 *  text below so that a report of it says which one. Only what the browser's passkey request itself
 *  rejected with (never a failure after it, such as saving the wallet); none when there is no such name. */
export function browserErrorName(e: unknown): string | null {
    if (!(e instanceof PasskeyUnavailableError)) return null;
    const name = ((e as { cause?: unknown }).cause as { name?: unknown } | null | undefined)?.name;
    return typeof name === 'string' && name !== 'Error' && /^[A-Za-z]{1,30}$/.test(name) ? name : null;
}

/** The browser failed in a way the wallet doesn't know; `name`: the browser's name for it. */
export function passkeyBrowserErrorText(fallback: string, name: string | null = null): string {
    return `This browser couldn't use a passkey. Nothing was changed. Try again, or ${fallback}.${name ? ` (${name})` : ''}`;
}

/** Why using or making a passkey failed, for the status line; `fallback`: what else to do; `making`:
 *  a new passkey was being made or used for the first time (not one the wallet already has). */
export function passkeyErrorText(e: unknown, fallback = 'use the PIN', making = false): string {
    if (e instanceof PasskeyCancelledError) {
        return making
            ? `No passkey was given. Try again, or ${fallback}.`
            : `No passkey was given, or it isn't on this device. Try again, or ${fallback}.`;
    }
    if (e instanceof PasskeyExistsError) {
        return 'A passkey for this wallet is already in that password manager, so nothing was added. To add another, choose a security key or another password manager in the prompt, where it offers one.';
    }
    if (e instanceof PasskeyPrfUnsupportedError) {
        const then = making ? ` ${fallback.charAt(0).toUpperCase()}${fallback.slice(1)}.` : '';
        return `This passkey can't unlock the wallet: this browser or password manager doesn't support it yet. Nothing was changed.${then}`;
    }
    if (e instanceof NewerFormatError) return NEWER_VERSION_PIN_ERROR;
    if (e instanceof PasskeyNotSavedError) {
        return e.reason === 'forgotten'
            ? "This browser's data for Cold Wallet was cleared meanwhile, and the wallet with it. Nothing was added."
            : 'The wallet changed meanwhile (it was locked, or changed in another tab). Nothing was added. Go back and try again.';
    }
    return passkeyBrowserErrorText(fallback, browserErrorName(e));
}
