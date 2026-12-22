// components/dialogs/MetaMaskConfig.tsx — MetaMask's settings (see SettingsDialog).
import React, { useContext } from "react";
import type { SettingsProps } from "./settingsNav";
import { keptMetaMaskAddresses, metaMaskGives } from "./integrationActions";
import { integrationLook } from "./partners";
import DemoNote from "./DemoNote";
import { SourceMark } from "../dashboard/AssetIcon";
import { sourceIconUrl } from "../../ui/assetIcons";
import AskRealWallet from "./AskRealWallet";
import Back from "./SettingsBack";
import AddressCopy from "./AddressCopy";
import { ASKING_METAMASK, flipMetaMask, integrationEnabled, METAMASK_REFUSED } from "./integrationSwitch";
/** MetaMask's settings. It has no keys: its switch and all else are saved at once. */
export default function MetaMaskConfig({ props }: { props: SettingsProps }) {
  const metaMask = props.metaMaskSwitch;
  const demo = props.demoPage;
  const askReal = useContext(AskRealWallet);
  const enabled = integrationEnabled(props, 'metamask');
  const { asking } = metaMask;
  const { name: title, mark, tint } = integrationLook('metamask');
  // MetaMask's own addresses here (the demo's, a sample); the wallet's others are in Addresses
  const mmAddrs = demo ? keptMetaMaskAddresses(props) : metaMaskGives(props);
  const kept = keptMetaMaskAddresses(props).length;

  return (
    <div className="dlg__body">
      <div className="cfg-head">
        <Back onClick={() => props.setIntegrationWindowNameSelected(null)} />
        <div className="cfg-title">
          <SourceMark className="intg__chip" icon={sourceIconUrl('metamask')} mark={mark} tint={tint} />
          <b>{title}</b>
        </div>
      </div>

      <div className="enable-row">
        {/* (it goes on only where MetaMask is on this device: elsewhere its switch can't be turned, and the
            panel says why) */}
        <button className={"switch" + (enabled || asking ? " on" : "")}
                disabled={!props.metaMaskHasProvider && !demo}
                title={!props.metaMaskHasProvider && !demo ? 'MetaMask isn’t on this device' : asking ? 'Cancel' : undefined}
                onClick={() => flipMetaMask(props)} />
        <div className="enable-row__txt">
          <b>Enable {title} integration</b>
          <small>{asking ? ASKING_METAMASK : `Sync balances automatically from ${title}`}</small>
        </div>
      </div>

      {/* (what it says of the wallet's addresses, which are read with it off too, and the way to them stay
          usable; only what is MetaMask's own is dimmed then) */}
      <div className="cfg-fields">
        {!props.metaMaskHasProvider && !demo && !kept && (
          <div className="notice">
            <div className="notice__ico">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
            </div>
            <div>
              <b>MetaMask not detected</b>
              <p>Install the MetaMask browser extension to connect your wallet automatically.</p>
              <a className="installbtn" href="https://metamask.io" target="_blank" rel="noreferrer">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 3v12M8 11l4 4 4-4M4 21h16" /></svg>
                Install MetaMask
              </a>
            </div>
          </div>
        )}
        {mmAddrs.length > 0 && (
          <div className="wallet-card">
            <div className="wallet-card__main">
              <div className="wallet-card__label">{mmAddrs.length > 1 ? 'Addresses' : 'Address'}</div>
              {mmAddrs.map((a) => (
                <div className="wallet-card__addr" key={a}><AddressCopy address={a} /></div>
              ))}
            </div>
          </div>
        )}
        {kept > 0 && !props.metaMaskHasProvider && !demo && (
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
            <span>MetaMask isn’t on this device. The wallet’s addresses are still read from public nodes; new MetaMask accounts are added where it is.{' '}
              <a className="cfg-note__link" href="https://metamask.io" target="_blank" rel="noreferrer">Install MetaMask</a></span>
          </div>
        )}
        {kept > 0 && !demo && (
          <button className="cfg-link" onClick={() => props.setIntegrationWindowNameSelected('addresses')}>
            Addresses, names and token search
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
        {asking && <progress style={{ width: '100%' }} />}
        {metaMask.refused && <div className="import-err" style={{ marginTop: 10 }}>{METAMASK_REFUSED}</div>}
        <div className={"cfg-fields" + (enabled ? "" : " off")}>
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
            Read-only access. We never request transaction permissions or your seed phrase.
          </div>
        </div>
      </div>

      {demo && <DemoNote onConnect={() => askReal('your MetaMask')}>The demo shows a sample wallet and its tokens.</DemoNote>}
    </div>
  );
}
