// components/dialogs/AddWallet.tsx — Settings → Add a wallet: one that isn't in this browser (on a phone, a hardware one),
// by its address. Once added, it is on the list of addresses.
import React from 'react';
import type { SettingsProps } from './settingsNav';
import { trackedAddresses } from '../../integrations/metamask/walletAddresses';
import AddressForm from './AddressForm';
import Back from './SettingsBack';

export default function AddWallet({ props }: { props: SettingsProps }) {
  const leave = () => props.setIntegrationWindowNameSelected(null);
  return (
    <div className="dlg__body">
      <AddressForm head={<div className="cfg-head"><Back onClick={leave} /><div className="cfg-title"><b>Add a wallet</b></div></div>}
                   tracked={trackedAddresses(props.userData.settings)} keyOf={props.refresh.keyOfAddress} onCancel={leave}
                   onSave={(address, name) => { props.saveAddress(address, name); props.setIntegrationWindowNameSelected('addresses'); }} />
    </div>
  );
}
