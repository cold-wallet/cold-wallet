// components/dialogs/BrowserWalletConfig.tsx — the settings of a wallet in the browser: MetaMask, Rabby… (see
// SettingsDialog).
import React, { useContext } from "react";
import type { SettingsProps } from "./settingsNav";
import type { BrowserWalletView } from "../Props";
import { evmAddresses, walletsGiving } from "./integrationActions";
import DemoNote from "./DemoNote";
import WaitBar from "../WaitBar";
import { SourceMark } from "../dashboard/AssetIcon";
import { walletSource } from "../../ui/visual";
import AskRealWallet from "./AskRealWallet";
import Back from "./SettingsBack";
import AddressCopy from "./AddressCopy";
import { METAMASK } from "../../refresh/scopeKeys";
import { sameAddress } from "../../integrations/metamask/scanQueue";
import { askingWallet, flipWallet, walletRefused } from "./integrationSwitch";

const InfoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
);

/** A wallet's settings. It has no keys: its switch and all else are saved at once. */
export default function BrowserWalletConfig({ props, view }: { props: SettingsProps; view: BrowserWalletView }) {
  const demo = props.demoPage;
  const askReal = useContext(AskRealWallet);
  const { name } = view.wallet;
  const { asking, refused } = view.switch;
  const { mark, tint, icon } = walletSource(view.wallet);
  // its own addresses here (the demo's, a sample); the open wallet's others are in Addresses
  const kept = evmAddresses(props);
  const addresses = !view.on ? [] : demo ? view.given : kept.filter((a) => view.given.some((g) => sameAddress(g, a)));
  /** the other wallets in the browser that give it too */
  const alsoIn = (address: string) => walletsGiving(props, address).filter((w) => w.key !== view.wallet.key).map((w) => w.name).join(', ');
  const shared = addresses.some(alsoIn);

  return (
    <div className="dlg__body">
      <div className="cfg-head">
        <Back onClick={() => props.setIntegrationWindowNameSelected(null)} />
        <div className="cfg-title">
          <SourceMark className="intg__chip" icon={icon} mark={mark} tint={tint} />
          <b>{name}</b>
        </div>
      </div>

      <div className="enable-row">
        <button className={"switch" + (view.on || asking ? " on" : "")} title={asking ? 'Cancel' : undefined}
                aria-label={`Connect ${name}`} aria-pressed={view.on || asking} onClick={() => flipWallet(view)} />
        <div className="enable-row__txt">
          <b>Connect {name}</b>
          <small>{asking ? askingWallet(name) : view.on || demo ? `Sync balances automatically from ${name}`
            : `${name} will ask which of its addresses to give this site`}</small>
        </div>
      </div>

      {/* (the way to the wallet’s addresses, which are read with it off too, stays usable) */}
      <div className="cfg-fields">
        {asking && <WaitBar label={askingWallet(name)} />}
        {addresses.length > 0 && (
          <div className="wallet-card">
            <div className="wallet-card__main">
              <div className="wallet-card__label">{addresses.length > 1 ? 'Addresses' : 'Address'}</div>
              {addresses.map((a) => (
                <div className="wallet-card__addr" key={a}>
                  <AddressCopy address={a} />
                  {alsoIn(a) && <small className="wallet-card__also">· also in {alsoIn(a)}</small>}
                </div>
              ))}
            </div>
          </div>
        )}
        {kept.length > 0 && !demo && (
          <button className="cfg-link" onClick={() => props.setIntegrationWindowNameSelected('addresses')}>
            Addresses, names and token search
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
        {refused && <div className="import-err" style={{ marginTop: 10 }}>{walletRefused(name)}</div>}
        {shared && (
          <div className="cfg-note"><InfoIcon /><span>An address in two wallets is counted once, under the wallet connected first.</span></div>
        )}
        {!view.on && !demo && (
          <div className="cfg-note"><InfoIcon /><span>Found in this browser. Nothing is read from it until you connect it.</span></div>
        )}
        <div className="cfg-note">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
          {/* (MetaMask's own window says "Send requests for transactions" of any site, whatever it asks for) */}
          <span>Read-only: Cold Wallet asks only for your addresses, never for a signature, a transaction or your seed phrase.
            {view.wallet.key === METAMASK && !view.on && !demo && ' MetaMask shows every site the same list of permissions.'}</span>
        </div>
      </div>

      {demo && <DemoNote onConnect={() => askReal(`your ${name}`)}>The demo shows a sample wallet and its tokens.</DemoNote>}
    </div>
  );
}
