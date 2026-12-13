// components/dialogs/ConfirmAddressRemove.tsx — asked before an address is taken off the wallet's
// list (one MetaMask doesn't give here): its balances and its search of tokens go with it. What is
// worth knowing then: the address and its funds stay as they are (nothing is done on the chain or in
// MetaMask), only this wallet stops tracking it.
import React from 'react';
import ConfirmRemove from './ConfirmRemove';

export default function ConfirmAddressRemove({ address, name, onRemove, onCancel }:
  { address: string; /** what the user calls it, if anything */ name?: string; onRemove: () => void; onCancel: () => void }) {
  return (
    <ConfirmRemove title="Remove address?" onRemove={onRemove} onCancel={onCancel}
                   text="Its balances leave your portfolio. The funds on it aren't touched: this only stops tracking it here.">
      {/* the whole address, in two even lines rather than broken wherever the box ends */}
      <div className="confirm__asset confirm__asset--addr">
        {name && <b className="confirm__name">{name}</b>}
        <code className="confirm__addr"><span>{address.slice(0, 22)}</span><span>{address.slice(22)}</span></code>
      </div>
    </ConfirmRemove>
  );
}
