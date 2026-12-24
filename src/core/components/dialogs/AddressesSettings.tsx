// components/dialogs/AddressesSettings.tsx — Settings → Addresses: every address the wallet tracks, one list.
// Those a wallet in the browser (MetaMask) gives on this device are marked as its: they can be given a name, but not
// taken off while it gives them (it would give them again). Each says what it holds, or how far the search of its tokens is. All is saved at once.
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SettingsProps } from './settingsNav';
import type { IntegrationActionsProps } from './integrationActions';

export type AddressesSettingsProps = IntegrationActionsProps & Pick<SettingsProps,
  | 'changeUserData' | 'saveAddress' | 'removeMetaMaskAddress' | 'searchAllMetaMaskTokens' | 'refresh'
  | 'allAssets' | 'priceService' | 'pricePending' | 'totalCurrency' | 'hideAmounts'
  | 'setIntegrationWindowNameSelected'>;
import { withSettings, type TrackedAddress } from '../../domain/UserData';
import { isAddressAsset } from '../../domain/AssetDTO';
import { trackedAddresses } from '../../integrations/metamask/walletAddresses';
import { networkOfAddress } from '../../integrations/chains/chainAddresses';
import { utxoKeyOf } from '../../integrations/chains/utxoKeys';
import { makeMoney, USD } from '../../ui/money';
import { totalUsd, valueAssets } from '../../ui/portfolio';
import { shortAddress, walletSource } from '../../ui/visual';
import AddressCopy from './AddressCopy';
import AddressForm from './AddressForm';
import AskRealWallet from './AskRealWallet';
import ConfirmAddressRemove from './ConfirmAddressRemove';
import { walletsGiving } from './integrationActions';
import Back from './SettingsBack';

/** Where an address is looked at: an EVM one on all the EVM networks at once, the others' on their own; a
 *  wallet's key nowhere (an explorer takes an address). */
const explorerUrl = (t: TrackedAddress): string | null => {
  const { address } = t;
  const network = networkOfAddress(address);
  if (network === 'tron') return `https://tronscan.org/#/address/${address}`;
  if (network === 'ton') return `https://tonviewer.com/${address}`;
  if (network === 'solana') return `https://solscan.io/account/${address}`;
  if (network === 'bitcoin' || network === 'litecoin') {
    if (utxoKeyOf(address)) return null;
    return t.network === 'litecoin' ? `https://litecoinspace.org/address/${address}` : `https://mempool.space/address/${address}`;
  }
  return `https://blockscan.com/address/${address}`;
};
/** the characters a sum may have with its cents ("$12,345.67") */
const LONG_SUM = 10;
/** "MetaMask, Rabby and Phantom" */
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const percent = (p: { done: number; total: number }) => Math.floor(p.done * 100 / p.total);

export const AddressesIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M3 7a2 2 0 0 1 2-2h12v4M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2H5a2 2 0 0 1-2-2z" /><path d="M16.5 14h.01" />
  </svg>
);

export default function AddressesSettings({ props }: { props: AddressesSettingsProps }) {
  const askReal = useContext(AskRealWallet);
  const demo = props.demoPage;
  const tracked = trackedAddresses(props.userData.settings);
  /** the wallets in the browser that give it here, first the one it is counted under */
  const giving = (a: string) => walletsGiving(props, a);
  const called = (a: TrackedAddress) => a.name || shortAddress(a.address);

  /** 'add', or the address whose name is changed */
  const [form, setForm] = useState<string | null>(null);
  /** the address whose buttons show under it */
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const removable = (a: string) => tracked.some((t) => t.address === a) && !giving(a).length;
  // asked only while it can still be removed: a wallet in the browser may start giving it (or it may go) meanwhile, and then
  // the question is gone, not just hidden (it isn't back when that stops giving it again)
  const asking = removing && removable(removing) ? removing : null;

  // Where the keyboard goes as a form or the question closes, or an address goes: not to the page under the
  // Settings window. (Nor by what was focused before: a click doesn't focus a button in Safari.)
  const panel = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);
  const moreOf = (a: string) => `[data-more="${a}"]`;
  const near = (address: string) => {
    const at = tracked.findIndex((t) => t.address === address);
    const next = tracked[at + 1] ?? tracked[at - 1];
    return next ? moreOf(next.address) : '[data-add]';
  };
  useEffect(() => {
    if (removing && !asking) {
      focusAfter.current = moreOf(removing);
      setRemoving(null);
    }
  }, [removing, asking]);
  useEffect(() => {
    const next = focusAfter.current;
    if (next === null) return;
    focusAfter.current = null;
    (panel.current?.querySelector<HTMLElement>(next) || panel.current?.querySelector<HTMLElement>('.backbtn'))?.focus();
  });

  // what each holds, as the dashboard counts it
  const hideDust = props.userData.settings.metaMask?.hideSmallAssets !== false;
  const { allAssets, priceService, pricePending } = props;
  const [valued, small] = useMemo(() => {
    const value = (hide: boolean) => valueAssets((allAssets ?? []).filter(isAddressAsset), priceService, hide, pricePending);
    const shown = value(hideDust);
    const ids = new Set(shown.map((v) => v.id));
    return [shown, value(false).filter((v) => !ids.has(v.id))]; // (and those hidden: small, or without a price)
  },
    // pricePending is a new function each render; what it answers changes with the prices
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allAssets, priceService, hideDust]);
  const money = useMemo(() => makeMoney(props.totalCurrency ?? USD, priceService), [props.totalCurrency, priceService]);

  /** a sum as short as there is room for beside an address on a phone: a long one in whole units, and its
   *  currency's code on a line of its own where they don't fit in one either */
  const worth = (usd: number) => {
    const exact = money.mask(usd, props.hideAmounts);
    return (exact.length > LONG_SUM ? money.mask(usd, props.hideAmounts, { cents: false }) : exact).replace('\u00a0', ' ');
  };

  const setHideDust = (v: boolean) => {
    props.changeUserData((now) => withSettings(now, { metaMask: { ...now.settings.metaMask, hideSmallAssets: v } }));
  };

  const renaming = form && form !== 'add' ? tracked.find((t) => t.address === form) : undefined;
  if (form === 'add' || renaming) {
    const close = () => { focusAfter.current = renaming ? moreOf(renaming.address) : '[data-add]'; setForm(null); };
    return (
      <div className="dlg__body" ref={panel} key="form">
        <AddressForm head={<div className="cfg-head">
                       <Back onClick={close} />
                       <div className="cfg-title"><b>{renaming ? 'Name of the address' : 'Add a wallet'}</b></div>
                     </div>}
                     tracked={tracked} renaming={renaming} keyOf={props.refresh.keyOfAddress} onCancel={close}
                     onSave={(address, name) => { props.saveAddress(address, name); setOpen(null); close(); }} />
      </div>
    );
  }

  const scanAll = props.refresh.metaMaskScan;
  return (
    <div className="dlg__body" ref={panel} key="list">
      <div className="cfg-head">
        <Back onClick={() => props.setIntegrationWindowNameSelected(null)} />
        <div className="cfg-title"><b>Addresses</b></div>
        <button className="btn btn--p addr-add" data-add onClick={() => { if (demo) askReal('an address of your own'); else setForm('add'); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Add
        </button>
      </div>
      <p className="data-desc">{tracked.length
        ? 'Balances are read from public nodes. Nothing is signed, no private keys are needed.'
        : 'Follow a wallet by its address: its tokens show up on the dashboard and update by themselves. Nothing is signed, no private keys are needed.'}</p>

      {tracked.length > 0 && (
        <ul className="addr-list">
          {tracked.map((t) => {
            const a = t.address;
            const from = giving(a);
            const own = valued.filter((v) => v.asset.address === a);
            const scan = props.refresh.scanOfAddress?.(a);
            const searching = scan && scan.total ? percent(scan) : null;
            const unpriced = own.filter((v) => !v.priced).length;
            const isOpen = open === a;
            const explorer = explorerUrl(t);
            // (one of a key's addresses on the list too: its balance is counted in the key)
            const inKey = props.refresh.keyOfAddress?.(a);
            // (read, but not all of it: said on hover and under More, the row says only that)
            const note = props.refresh.addressNote?.(a);
            return (
              <li className={'addr-row' + (isOpen ? ' is-open' : '')} key={a}>
                <div className="addr-row__main">
                  {(t.name || from.length > 0) && (
                    <div className="addr-row__head">
                      {t.name && <span className="addr-row__name">{t.name}</span>}
                      {from.map((w) => <span className="wallet-card__src" key={w.key} style={{ '--tint': walletSource(w).tint } as React.CSSProperties}>{w.name}</span>)}
                    </div>
                  )}
                  <AddressCopy address={a} />
                </div>
                <div className="addr-row__worth">
                  {own.length > 0 && <b className="num">{unpriced === own.length ? '—' : worth(totalUsd(own))}</b>}
                  <small title={note ?? undefined}>{inKey ? `counted in ${called(inKey)}` : searching !== null ? `searching ${searching}%`
                    // (some of its tokens aren't checked yet: what is shown is so far)
                    : own.length ? `${own.length} token${own.length === 1 ? '' : 's'}${props.refresh.addressRead?.(a) === false || note ? ' so far' : ''}`
                      : small.some((v) => v.asset.address === a) ? 'all hidden'
                        : note ? 'none found so far'
                        // (what to look for, or to show, may not have loaded: nothing is known of it then)
                        : props.refresh.addressRead?.(a) === false ? 'not checked yet' : 'no tokens found'}</small>
                </div>
                <button className="copybtn addr-row__more" data-more={a} aria-expanded={isOpen} title="More"
                        aria-label={`More for ${called(t)}`} onClick={() => setOpen(isOpen ? null : a)}>
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                </button>
                {searching !== null && <div className="addr-row__bar" aria-hidden="true"><i style={{ width: `${searching}%` }} /></div>}
                {isOpen && (
                  <div className="addr-row__acts">
                    <button className="btn row__btn" onClick={() => setForm(a)}>{t.name ? 'Rename' : 'Name it'}</button>
                    {/* (not a link: Google Analytics records the address of a link to another site as it is pressed, and
                        this one holds the wallet's) */}
                    {!demo && explorer && <button className="btn row__btn" onClick={() => window.open(explorer, '_blank', 'noopener,noreferrer')}>Explorer</button>}
                    {from.length > 0
                      ? <small className="addr-row__why">{listed(from.map((w) => w.name))} give{from.length > 1 ? '' : 's'} it here. To remove it, disconnect it in {from.length > 1 ? 'them' : from[0].name} first.</small>
                      : <button className="btn row__btn row__btn--del" aria-label={'Remove ' + a} onClick={() => setRemoving(a)}>Remove</button>}
                    {note && <small className="addr-row__why">{note}</small>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {asking && (
        <ConfirmAddressRemove address={asking} name={tracked.find((t) => t.address === asking)?.name}
                              onCancel={() => { focusAfter.current = `[aria-label="Remove ${asking}"]`; setRemoving(null); }}
                              onRemove={() => { focusAfter.current = near(asking); setRemoving(null); setOpen(null); props.removeMetaMaskAddress(asking); }} />
      )}

      {/* (an EVM address's tokens are searched for; a Tron or TON one's all come in one answer) */}
      {tracked.some((t) => t.network === 'evm') && !demo && (
        <div className="cfg-note scan-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span className="scan-row__txt">Popular tokens are searched on refresh and every 30 minutes, all once a day.</span>
          {scanAll && scanAll.total
            ? <span className="scan-row__pct">{percent(scanAll)}%</span>
            : <button className="btn scan-row__btn" onClick={props.searchAllMetaMaskTokens}>Search all now</button>}
        </div>
      )}
      {tracked.length > 0 && (
        <div className="enable-row addr-dust">
          <button className={'switch' + (hideDust ? ' on' : '')} title={hideDust ? 'Showing only ≥ $0.01' : 'Showing all'}
                  aria-label="Hide small balances" aria-pressed={hideDust} onClick={() => setHideDust(!hideDust)} />
          <div className="enable-row__txt">
            <b>Hide small balances</b>
            <small>Don’t show address balances worth less than $0.01 or without a price{small.length > 0 && ` · ${small.length} hidden now`}</small>
          </div>
        </div>
      )}
    </div>
  );
}
