// components/dialogs/BrowserWallets.tsx — the wallets found in this browser, in Settings: MetaMask, Rabby… Each is
// connected on its own (see SettingsDialog). None: how to come by one.
import React from "react";
import type { SettingsProps } from "./settingsNav";
import type { BrowserWalletView } from "../Props";
import { uniqueAddresses } from "../../integrations/metamask/scanQueue";
import { shortAddress, walletSource } from "../../ui/visual";
import IntegrationRow from "./IntegrationRow";
import useConnectedFirst from "./useConnectedFirst";
import { askingWallet, flipWallet, walletRefused } from "./integrationSwitch";

/** A phone or a tablet: a wallet there is an app, and the page is open in its own browser. */
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function statusOf(props: SettingsProps, view: BrowserWalletView): string {
  if (view.switch.asking) return askingWallet(view.wallet.name);
  if (!view.on) return props.demoPage ? 'Not connected' : 'Found · not connected';
  // (those it gives here, not the open wallet's other addresses; none while it is locked, or the site isn't allowed any)
  const given = props.demoPage ? view.given : uniqueAddresses(view.given);
  const name = given.length > 1 ? `${given.length} addresses` : given.length ? shortAddress(given[0]) : 'No account shared now';
  const scan = props.demoPage ? props.refresh.metaMaskScan : props.refresh.scanOf?.(view.wallet.key) ?? null;
  return scan && scan.total ? `${name} · searching tokens ${Math.floor(scan.done * 100 / scan.total)}%` : name;
}

export default function BrowserWallets({ props }: { props: SettingsProps }) {
  const here = useConnectedFirst(props.browserWallets.filter((v) => v.here), (v) => v.wallet.key, (v) => (v.on ? 0 : 1));
  // (still looked for, for a moment as the page opens: neither here nor missing yet)
  if (!here.length && !props.walletsSearched) return null;
  const phone = isPhone();
  const addresses = (
    <button type="button" className="cfg-note__link" onClick={() => props.setIntegrationWindowNameSelected('addresses')}>Addresses</button>
  );
  return (
    <div className="sect">
      <div className="sect__label">{phone && here.length === 1 && !props.demoPage ? 'Wallet in this app' : 'Wallets in this browser'}</div>
      {here.length > 0 ? (
        <div className="intg-grid intg-grid--even">
          {here.map((view) => {
            const { key, name } = view.wallet;
            return (
              <IntegrationRow key={key} source={{ ...walletSource(view.wallet), name }} on={view.on} asking={view.switch.asking}
                              status={statusOf(props, view)} error={view.switch.refused && walletRefused(name)}
                              onFlip={() => flipWallet(view)} onOpen={() => props.setIntegrationWindowNameSelected(key)} />
            );
          })}
        </div>
      ) : (
        <div className="cfg-note cfg-note--first">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
          {phone
            ? <span>This browser has no wallet of its own. Add a wallet’s addresses in {addresses}, or open this site in the browser inside your wallet’s app (MetaMask, Trust…).</span>
            : <span>No wallet extension in this browser. With one (MetaMask, Rabby, Coinbase Wallet…) its addresses come here at once; without one, add them in {addresses}.{' '}
              <a className="cfg-note__link" href="https://metamask.io" target="_blank" rel="noreferrer">Get MetaMask</a></span>}
        </div>
      )}
    </div>
  );
}
