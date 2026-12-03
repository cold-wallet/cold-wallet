// components/passkey/passkeyText.ts — what a passkey is used with on this device, and what to say when
// one didn't work.
import { PasskeyCancelledError, PasskeyExistsError, PasskeyPrfUnsupportedError, PasskeyUnavailableError, deviceLabel } from '../../services/passkey';
import { NewerFormatError } from '../../services/PinVault';
import { NEWER_VERSION_PIN_ERROR } from '../pin/PinDialog';
import { PasskeyNotSavedError } from '../../services/UserDataService';

/** What this kind of device can ask for when a passkey of its own is used: all its ways, since a site
 *  isn't told which of them this one has (an iPhone SE has Touch ID, some Android phones a face that
 *  counts). None where even that can't be told (Linux, a Chromebook): a password manager with a PIN of
 *  its own, a phone or a security key. `short`: the same for a label. */
function waysHere(): { short: string; ways: string[] } | null {
    switch (deviceLabel()) {
        case 'iPhone':
        case 'iPad': return { short: 'Face ID, Touch ID', ways: ['Face ID', 'Touch ID', 'your passcode'] };
        case 'Mac': return { short: 'Touch ID', ways: ['Touch ID', 'your Mac’s password'] };
        case 'Windows': return { short: 'Windows Hello', ways: ['Windows Hello'] };
        case 'Android': return { short: 'fingerprint, face', ways: ['your fingerprint', 'face', 'screen lock'] };
        default: return null;
    }
}
const onApple = () => ['iPhone', 'iPad', 'Mac'].includes(deviceLabel());
const onMobile = () => ['iPhone', 'iPad', 'Android'].includes(deviceLabel());
const oneOf = (ways: string[]) => (ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : ways[0]);

/** After the word "passkey" in a label: " (Touch ID)"; nothing where it can't be told. */
export function passkeyHint(): string {
    const here = waysHere();
    return here ? ` (${here.short})` : '';
}

/** What a passkey of the wallet may be used with here: this device, a security key or, on a computer, a
 *  phone (its QR code). */
export const passkeyWays = () => oneOf([
    ...(waysHere()?.ways ?? ['your password manager']),
    ...(onMobile() ? [] : ['a phone']),
    'a security key',
]);

/** Where another passkey of the wallet can go, when this device keeps one already. */
export const otherPasskeyPlaces = () => oneOf(['a security key', ...(onMobile() ? [] : ['a phone']), 'another password manager']);

/** What a new passkey is, for the screens that make one. */
export function newPasskeyText(): string {
    const here = waysHere();
    const example = `(for example ${onApple() ? 'iCloud Keychain or ' : ''}Google Password Manager)`;
    return `${here
        ? `Your device asks for ${oneOf(here.ways)}, and keeps the passkey in its password manager ${example}.`
        : `Your browser keeps the passkey in a password manager ${example}, on a phone or on a security key.`} It works only on this site.`;
}

/** Browsers that can use passkeys on this device, as an example. */
export const passkeyBrowsers = () => (onApple() ? 'Safari or Chrome' : 'Chrome');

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
        return `A passkey for this wallet is already in that password manager, so nothing was added. To add another, choose ${otherPasskeyPlaces()} in the prompt, where it offers one.`;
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
