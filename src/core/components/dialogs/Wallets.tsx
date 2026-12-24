// components/dialogs/Wallets.tsx — the wallets in Settings (see SettingsDialog): those found in this browser (MetaMask,
// Rabby…), each connected on its own; any other, added by its address; and the addresses there are.
import React, { useContext } from "react";
import type { SettingsProps } from "./settingsNav";
import type { BrowserWalletView } from "../Props";
import { uniqueAddresses } from "../../integrations/metamask/scanQueue";
import { trackedAddresses } from "../../integrations/metamask/walletAddresses";
import { shortAddress, walletSource } from "../../ui/visual";
import useWalletWays from "../../utils/useWalletWays";
import AddTile from "./AddTile";
import { AddressesIcon } from "./AddressesSettings";
import AskRealWallet from "./AskRealWallet";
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

export default function Wallets({ props }: { props: SettingsProps }) {
  const askReal = useContext(AskRealWallet);
  const { long: how } = useWalletWays();
  const open = props.setIntegrationWindowNameSelected;
  const here = useConnectedFirst(props.browserWallets.filter((v) => v.here), (v) => v.wallet.key, (v) => (v.on ? 0 : 1));
  const any = here.length > 0 || trackedAddresses(props.userData.settings).length > 0;
  return (
    <div className="sect">
      <div className="sect__label">Wallets</div>
      <div className="intg-grid">
        {here.map((view) => {
          const { key, name } = view.wallet;
          return (
            <IntegrationRow key={key} source={{ ...walletSource(view.wallet), name }} on={view.on} asking={view.switch.asking}
                            status={statusOf(props, view)} error={view.switch.refused && walletRefused(name)}
                            onFlip={() => flipWallet(view)} onOpen={() => open(key)} />
          );
        })}
        <div className="addintg">
          <AddTile name={any ? 'Add another wallet' : 'Add a wallet'} how={how} view="add-wallet"
                   onClick={() => { if (props.demoPage) askReal('an address of your own'); else open('add-wallet'); }} />
        </div>
      </div>
      <AddressesRow props={props} />
      {/* (not while they are still looked for, for a moment as the page opens) */}
      {!any && props.walletsSearched && (isPhone()
        ? <p className="sect__note">Or open this site in the browser inside your wallet’s app, such as MetaMask or Trust, and connect it here.</p>
        : <p className="sect__note">A wallet extension, such as MetaMask or Rabby, shows up here by itself.{' '}
          <a className="cfg-note__link" href="https://metamask.io" target="_blank" rel="noreferrer">Get MetaMask</a></p>)}
    </div>
  );
}

/** The wallet's addresses, once it has any: how many, and how far the search of their tokens is. */
function AddressesRow({ props }: { props: SettingsProps }) {
  const count = trackedAddresses(props.userData.settings).length;
  const scan = props.refresh?.metaMaskScan;
  if (!count) return null;
  return (
    <div className="intg-grid intg-grid--after">
      <div className="intg cfg intg--wide on" onClick={() => props.setIntegrationWindowNameSelected('addresses')}>
        <span className="intg__chip intg__chip--addr"><AddressesIcon /></span>
        <div className="intg__main">
          <button type="button" className="intg__name" data-view="addresses">Addresses</button>
          <div className="intg__status live">
            <span className="ldot" />
            {`${count} address${count === 1 ? '' : 'es'}${scan && scan.total ? ` · searching tokens ${Math.floor(scan.done * 100 / scan.total)}%` : ''}`}
          </div>
        </div>
        <span className="intg__chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg></span>
      </div>
    </div>
  );
}
