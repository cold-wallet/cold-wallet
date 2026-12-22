// components/passkey/walletWays.ts — what the open wallet can be confirmed with in this browser.
import type Props from '../Props';

export type Way = 'pin' | 'passkey' | 'phrase';

/** The ways the open wallet can be confirmed with in this browser. */
/** What confirmWays reads of the app. */
export type WalletWaysProps = Pick<Props, 'vaultInfo' | 'userDataHolder' | 'passkeysHere'>;

export function confirmWays(props: WalletWaysProps): Record<Way, boolean> {
    const info = props.vaultInfo;
    return {
        passkey: props.passkeysHere && !!info?.passkeys.length,
        pin: info ? !!info.pin : props.userDataHolder.pinCodeEncrypted,
        phrase: !!info?.hasPassPhrase,
    };
}
