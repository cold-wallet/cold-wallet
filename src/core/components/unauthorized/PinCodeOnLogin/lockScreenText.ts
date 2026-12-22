// PinCodeOnLogin/lockScreenText.ts — what the lock screen says: why it is locked, the links between the ways
// of unlocking, and what went wrong (see PinCodeOnLogin).
import { NEWER_VERSION_PIN_ERROR } from "../../pin/PinDialog";
import type { UnlockMethod } from "../../../services/KeyVault";
import type { LockReason } from "../../../services/storedWallet";
import { AUTO_LOCK_AFTER } from "../../../utils/useIdleLock";
import { passkeyBrowserErrorText, passkeyWays } from "../../passkey/passkeyText";
import type { PasskeyFailure } from "./useUnlockFlow";

export const LOCK_INTRO: Record<LockReason, string> = {
    manual: 'Your portfolio is locked.',
    idle: `Locked after ${Math.round(AUTO_LOCK_AFTER / 60_000)} minutes without activity.`,
    opened: 'Opened in another tab or window. Enter your PIN to use it here.',
    elsewhere: 'The wallet was changed in another tab. Enter its current PIN to unlock.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then enter your PIN.',
    device: 'This browser no longer has the key that lets your PIN open this wallet. Use your pass-phrase.',
    updated: 'Cold Wallet was updated. Enter your PIN.',
};

/** The same, above the passkey (only what isn't "it is locked"). */
export const LOCK_INTRO_PASSKEY: Partial<Record<LockReason, string>> = {
    idle: LOCK_INTRO.idle,
    opened: 'Opened in another tab or window.',
    elsewhere: 'The wallet was changed in another tab.',
    outdated: 'An older copy of Cold Wallet in another tab saved this wallet. Reload or close that tab, then unlock.',
    updated: 'Cold Wallet was updated.',
};

/** The link that switches to each way of unlocking from another one. */
export const OTHER_METHOD_LINK: Record<UnlockMethod, string> = {
    pin: 'Use the PIN instead',
    passkey: 'Unlock with a passkey',
    passphrase: 'Forgot PIN? Use your pass-phrase',
};

export const DEVICE_INTRO_PASSKEY = 'This browser no longer has the key that lets your PIN open this wallet. Use a passkey or your pass-phrase.';
export const DEVICE_INTRO_PASSKEY_ONLY = 'This browser no longer has the key that lets your PIN open this wallet. Use a passkey.';
export const passkeyIntro = () => `Use a passkey of this wallet: ${passkeyWays()}.`;
/** in place of "saved by a newer version… reload", while the page loads that version to reload into it */
export const UPDATING = 'Updating Cold Wallet…';

/** What to say when a passkey didn't open the wallet; `fallback`: the other way to try; `name`: the
 *  browser's name for what went wrong, when it failed in a way the wallet doesn't know. */
export function passkeyFailureText(failure: PasskeyFailure, fallback: string, name: string | null): string {
    switch (failure) {
        case 'cancelled': return `No passkey was given, or it isn't on this device. Try again, or ${fallback}.`;
        case 'no-prf': return `This passkey can't unlock the wallet in this browser. ${fallback.charAt(0).toUpperCase() + fallback.slice(1)}.`;
        case 'wrong': return "This passkey doesn't open this wallet.";
        case 'changed': return 'The wallet was changed in another tab. Try again.';
        case 'newer': return NEWER_VERSION_PIN_ERROR;
        default: return passkeyBrowserErrorText(fallback, name);
    }
}

/** The PIN can't open the wallet here any more, and nothing else opens it in this browser. */
export const DEVICE_KEY_GONE = "This browser no longer has the key that lets your PIN open this wallet, and nothing else opens it here.";

/** The PIN couldn't be checked (e.g. this browser's key store can't be read now), for a wallet that
 *  the pass-phrase can open too. */
export const BROWSER_PIN_ERROR_OR_PHRASE = "This browser couldn't check the PIN. Nothing was changed. Try again, or unlock with your pass-phrase.";
