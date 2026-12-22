// components/pin/ChangePin.tsx — Settings → Change PIN (or Set a PIN, for a wallet that opens with a
// passkey only), in the same compact dialog as every other PIN screen: the wallet is confirmed first
// (step 1 of 3: a passkey, the current PIN, or the pass-phrase when the PIN is forgotten), then the new
// PIN twice (PinSetup). The wallet is locked with the new PIN only after it is confirmed; Back on any
// step returns to Settings unchanged.
import React, { useRef, useState } from 'react';
import type { SettingsProps } from '../dialogs/settingsNav';
import type { ConfirmWalletProps } from '../passkey/ConfirmWallet';

export type ChangePinProps = ConfirmWalletProps
  & Pick<SettingsProps, 'setWalletPin' | 'demoPage' | 'setPinChanged' | 'setPinCodeSettingsRequested'>;
import PinSetup from './PinSetup';
import type { PinCheck } from '../../services/UserDataService';
import ConfirmWallet from '../passkey/ConfirmWallet';
import { confirmWays } from '../passkey/walletWays';

export default function ChangePin({ props }: { props: ChangePinProps }) {
  // a wallet without any lock yet (an old one, a restored backup that had none) has nothing to confirm
  const locked = props.userDataHolder.pinCodeEncrypted;
  const hasPin = confirmWays(props).pin;
  const [verified, setVerified] = useState(!locked);
  // what confirming the wallet gave (a wallet of the format with a data key needs it to change the PIN)
  const check = useRef<PinCheck | null>(null);
  const back = () => props.setPinCodeSettingsRequested(false);
  const title = hasPin ? 'Change PIN' : 'Set a PIN';

  async function save(pin: string) {
    await props.setWalletPin(pin, check.current);
    // Settings then says so: changed, what it means for older backups (those made with an earlier PIN,
    // with a pass-phrase any from before it was set, still ask for it); set, what it adds
    props.setPinChanged(hasPin ? 'changed' : 'set');
    props.setPinCodeSettingsRequested(false);
  }

  if (!verified) {
    return <ConfirmWallet props={props} title={title} step="Step 1 of 3" onBack={back}
                          onChecked={(c) => { check.current = c; setVerified(true); }} />;
  }
  return <PinSetup title={title} onBack={back} onDone={save} stepOffset={locked ? 1 : 0}
                   hasPassPhrase={!!props.vaultInfo?.hasPassPhrase} hasPasskey={!!props.vaultInfo?.passkeys.length} demo={props.demoPage} />;
}
