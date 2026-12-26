// components/dialogs/EditDialog.tsx — add / edit a manual asset. What is typed is its own: it goes when the
// window closes, whichever way. Two add stages: pick currency → details; edit jumps straight to details.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AmountInput from './AmountInput';
import Props from '../Props';
import AssetDTO from '../../domain/AssetDTO';
import { kindOf, typeOf, type AssetKind, type CurrencyPick } from '../../domain/currencyKind';
import uuidGenerator from '../../utils/uuidGenerator';
import {
  AMOUNT_ERROR_TEXT, MAX_ASSET_NAME_LENGTH, MAX_SCALE, NAME_ERROR_TEXT, amountScale,
  defaultAssetName, normalizeAmount, validateAmount, validateAssetName, type AmountError, type NameError,
} from '../../utils/amount';
import { assetColor, assetSource, MANUAL_SOURCE } from '../../ui/visual';
import { groupNamed, groupSources, isWalletGroup, isWalletName, ownGroups } from '../../ui/groups';
import GroupPicker from './GroupPicker';
import { CoinChip } from '../dashboard/AssetIcon';
import StockWorth from './StockWorth';
import useStocksList from './useStocksList';
import searchAssets, { type AssetChoice } from '../../utils/searchAssets';
import type { Stock } from '../../integrations/stocks/stocks';
import useBackCloses from '../../utils/useBackCloses';
import useWalletWays from '../../utils/useWalletWays';
import { addressProblem, detectAddress } from '../../utils/detectAddress';
import { trackedAddress, trackedAddresses } from '../../integrations/metamask/walletAddresses';
import { widerKey } from '../../integrations/chains/chainAddresses';
import { shortAddress } from '../../ui/visual';
import AddressForm from './AddressForm';
import { AddressesIcon } from './AddressesSettings';
import RealWalletNeeded from './RealWalletNeeded';

const POPULAR: CurrencyPick[] = [
  { code: 'USD', kind: 'fiat' }, { code: 'EUR', kind: 'fiat' }, { code: 'UAH', kind: 'fiat' },
  { code: 'USDT', kind: 'crypto' }, { code: 'BTC', kind: 'crypto' }, { code: 'ETH', kind: 'crypto' },
];
const KIND_LABEL: Record<AssetKind, string> = { fiat: 'Fiat', crypto: 'Crypto', stock: 'Stock' };
const labelOf = (o: AssetChoice): string => (o.kind === 'stock' && o.stock.type === 'etf' ? 'Fund' : KIND_LABEL[o.kind]);

export type EditDialogProps = Pick<Props,
  | 'userData' | 'changeUserData' | 'anyAssetExist' | 'demoPage' | 'allAssets' | 'saveAddress' | 'refresh'
  | 'currencyOptions' | 'prefetchPrice' | 'binanceCurrencies' | 'stocksOffered' | 'priceService' | 'pricePending'>;

export default function EditDialog({ props, editing, wallet = false, onClose, onSettings }: {
  props: EditDialogProps;
  /** the holding edited; null: a new one is added */
  editing: AssetDTO | null;
  /** opens at adding a wallet by its address, and goes with it */
  wallet?: boolean;
  onClose: () => void;
  /** Settings in its place, at its start or at Import */
  onSettings: (start: 'import' | null) => void;
}) {
  // the currency picked for a new holding, and what it is (ALL is the lek and a coin)
  const [picked, setPicked] = useState<{ code: string; kind: AssetKind; stock?: Stock } | null>(null);
  // Opens with the canonical value (a legacy "1012.0000000000000000000" shows as "1012") but never rounded to
  // the currency's precision: opening a holding to rename it must not change its amount. Falls back to the raw
  // string if it can't be parsed.
  const [newAmount, setNewAmount] = useState<string | null>(editing ? normalizeAmount(editing.amount) ?? editing.amount : null);
  const [newName, setNewName] = useState<string | null>(editing ? editing.name : null);
  const currency = editing ? editing.currency : picked?.code;
  // an address to track: what was pasted in the search, or '' (null: a holding is added)
  const [address, setAddress] = useState<string | null>(wallet && !props.demoPage ? '' : null);
  const [askReal, setAskReal] = useState(wallet && !!props.demoPage);
  const { short: byIts } = useWalletWays();
  const stage: 'pick' | 'details' | 'address' = currency ? 'details' : address !== null ? 'address' : 'pick';
  // what the holding is: its own type, or what was picked (ALL is the lek and a coin)
  const kind: AssetKind = editing ? kindOf(editing) : picked?.kind ?? 'crypto';
  /** which stock it is, kept with the holding (see AssetDTO.stock) */
  const stock: AssetDTO['stock'] = editing ? editing.stock : picked?.stock && { id: picked.stock.id, type: picked.stock.type === 'etf' ? 'etf' : 'stock' };
  const [q, setQ] = useState('');
  const stocks = useStocksList(props.stocksOffered, stage === 'pick');
  // (the price of the stock picked is asked for while its form is open, not of one left)
  const lookAt = useRef(props.stocksOffered?.lookAt);
  lookAt.current = props.stocksOffered?.lookAt;
  const looked = picked?.stock;
  useEffect(() => {
    if (!looked) return;
    lookAt.current?.(looked);
    return () => lookAt.current?.(null);
  }, [looked]);
  const [amountError, setAmountError] = useState<AmountError | null>(null);
  const [nameError, setNameError] = useState<NameError | null>(null);
  // The group it is listed in (see AssetDTO.group): the sources on now and the user's own groups to choose from.
  // null: as it was (a source switched off is kept, its balance in Cash / Manual until it is on again).
  const sources = useMemo(() => groupSources(props.userData.settings, props.allAssets ?? []),
    [props.userData.settings, props.allAssets]);
  const own = useMemo(() => ownGroups(props.userData.assets), [props.userData.assets]);
  const [group, setGroup] = useState<string | null>(null);
  const [groupTyped, setGroupTyped] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupError, setGroupError] = useState<'too-long' | 'wallet' | null>(null);
  const shownGroup = group ?? (editing ? assetSource(editing, new Map(sources.map((s) => [s.key, s]))).key : MANUAL_SOURCE.key);
  const groupNameLength = Array.from((groupTyped ?? '').replace(/\s+/g, ' ').trim()).length;
  // Decimal places the amount may have: ISO minor units for fiat (EUR 2, JPY 0), exchange
  // precision for crypto (a coin with a fiat's ticker doesn't get the fiat's). Drives both the input mask and the rounding on save. An existing
  // holding that already stores more decimals keeps them (it may predate the mask), so editing
  // only its name never rounds its amount.
  const currencyScale = currency
    ? amountScale(currency, kind, props.binanceCurrencies?.[currency]?.precision, editing?.decimalScale)
    : 8;
  const storedDecimals = editing ? ((normalizeAmount(editing.amount) ?? '').split('.')[1] ?? '').length : 0;
  const scale = Math.min(MAX_SCALE, Math.max(currencyScale, storedDecimals));
  // counted like validateAssetName (characters after trimming / collapsing spaces)
  const nameLength = Array.from((newName ?? '').replace(/\s+/g, ' ').trim()).length;

  const defaultName = defaultAssetName(currency ?? '', picked?.stock?.name);
  // default the name when first entering the details stage for a brand-new asset
  useEffect(() => {
    if (!editing && currency && newName == null) {
      setNewName(defaultName);
    }
    // eslint-disable-next-line
  }, [editing, currency]);

  function close() {
    onClose();
  }
  // Back: from a new holding's details to the currencies (as Change), else closes. (The step first: what
  // opens at once is put on top in the reverse order, see useBackCloses.)
  useBackCloses(!editing && stage === 'details' && back);
  useBackCloses(stage === 'address' && !wallet && (() => setAddress(null)));
  // (Escape as Back; Tab stays in it)
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(close, false, box);
  function pick(choice: CurrencyPick | AssetChoice) {
    setPicked({ code: choice.code, kind: choice.kind, ...('stock' in choice ? { stock: choice.stock } : {}) });
    // warm up a coin's price before the asset is even saved, so its USD value is ready (fiat is
    // priced from the rates)
    if (choice.kind === 'crypto') props.prefetchPrice(choice.code);
  }
  function back() {
    setPicked(null);
    setNewName(null);
    setNewAmount(null);
    // don't carry the previous currency's errors into the next one
    setAmountError(null);
    setNameError(null);
  }
  // (the demo reads nothing real)
  const track = (pasted: string) => { if (props.demoPage) setAskReal(true); else setAddress(pasted); };
  function save() {
    // Validate AND canonicalise: the stored amount is rounded to the currency's precision with
    // trailing zeros stripped, the name is trimmed — so "1,012.000…000" is saved as "1012".
    const amount = validateAmount(newAmount, scale);
    const name = validateAssetName(newName);
    setAmountError(amount.ok ? null : amount.error);
    setNameError(name.ok ? null : name.error);
    const named = groupTyped?.trim() ? groupTyped : null;
    const badGroup = named === null ? null : groupNameLength > MAX_ASSET_NAME_LENGTH ? 'too-long'
      : isWalletName(named, props.userData.settings) ? 'wallet' : null;
    setGroupError(badGroup);
    if (!amount.ok || !name.ok || badGroup) return;
    // where it goes: a group named now (a new one of the user's, or the one of that name), one chosen, or as it
    // was (not MetaMask's or an address's, should it have been put there before they were left out)
    const was = editing?.group;
    const kept = typeof was === 'string' && was && !isWalletGroup(was) ? was : undefined;
    const chosen = named !== null ? groupNamed(named, sources, own, MANUAL_SOURCE.label)
      : group !== null ? (group === MANUAL_SOURCE.key ? undefined : group) : kept;

    // Stored precision follows the value actually saved: the currency's scale, or more only if this
    // value itself has more decimals (a kept legacy amount) — never the replaced value's decimals.
    const savedDecimals = (amount.value.split('.')[1] ?? '').length;
    const savedScale = Math.min(MAX_SCALE, Math.max(currencyScale, savedDecimals));

    const asset = editing
      ? new AssetDTO(editing.id, editing.currency, amount.value, name.value, savedScale, editing.type)
      : new AssetDTO(uuidGenerator.generateUUID(), currency as string, amount.value, name.value, savedScale, typeOf(kind));
    if (chosen) asset.group = chosen;
    if (stock) asset.stock = stock;
    props.changeUserData((now) => ({
      ...now, assets: editing ? now.assets.map((a) => (a.id === asset.id ? asset : a)) : [asset, ...now.assets],
    }));
    close();
  }

  const results = q ? searchAssets(props.currencyOptions(), stocks.choices, q) : [];

  // an address pasted in the search: it is tracked; one that can't be is said so (a
  // mistyped one too, or one with something around it: any text with a long 0x…)
  const pasted = detectAddress(q);
  // (an EVM, Tron, TON, Bitcoin, Litecoin or Solana one, or a key: read here)
  const readable = pasted.kind === 'evm' || pasted.kind === 'tron' || pasted.kind === 'ton' || pasted.kind === 'bitcoin'
    || pasted.kind === 'litecoin' || pasted.kind === 'solana' ? pasted.address : null;
  const listed = readable ? trackedAddress(trackedAddresses(props.userData.settings), readable) : undefined;
  // (a wallet's key on the list written more narrowly isn't: this one widens it, see AddressForm)
  const already = listed && readable && !widerKey(readable, listed.address) ? listed : undefined;
  const notAddress = pasted.kind === 'other' || (pasted.kind === 'wrong' && (pasted.why !== 'unknown' || /0x[0-9a-f]{12}/i.test(q))) ? addressProblem(pasted) : null;

  const cur = (currency || '') as string;
  const color = assetColor(cur);

  return (
    <div className="scrim" onClick={close}>
      <div className="dialog" style={{ width: 480 }} ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="edit-title"
           onClick={(e) => e.stopPropagation()}>
        {stage === 'address' ? (
          <>
            <h3 id="edit-title">Add a wallet</h3>
            <AddressForm tracked={trackedAddresses(props.userData.settings)} initial={address ?? ''} keyOf={props.refresh?.keyOfAddress}
                         onCancel={wallet ? close : () => setAddress(null)}
                         onSave={(a, name) => { props.saveAddress(a, name); close(); }} />
          </>
        ) : stage === 'pick' ? (
          <>
            <h3 id="edit-title">Add asset</h3>
            <div className="asset-search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
              <input placeholder="Search currencies, coins, stocks" value={q} onChange={(e) => setQ(e.target.value)} autoFocus
                     // (an address is pasted here too: not for the browser's spellcheck, which may send it away)
                     autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
            </div>
            {q ? (
              <div className="asset-list">
                {readable && (
                  <button className="asset-li asset-li--addr" disabled={!!already} onClick={() => track(readable)}>
                    <span className="asset-li__ico"><AddressesIcon /></span>
                    <span className="asset-li__main">
                      <span className="asset-li__code">{already ? already.name || shortAddress(readable) : `Track ${shortAddress(readable)}`}</span>
                      <span className="asset-li__name">{already ? 'Already on your list of addresses' : 'Its balances update by themselves'}</span>
                    </span>
                  </button>
                )}
                {results.map((o) => {
                  const c = assetColor(o.code);
                  return (
                    <div className="asset-li" key={o.kind + ':' + o.code} onClick={() => pick(o)}>
                      <CoinChip className="asset-li__ico" code={o.code} kind={o.kind} color={c} />
                      <div className="asset-li__main">
                        <div className="asset-li__code" title={o.code}>{o.code}</div>
                        <div className="asset-li__name">{o.name || o.code}</div>
                      </div>
                      <span className="asset-li__kind">{labelOf(o)}</span>
                    </div>
                  );
                })}
                {results.length === 0 &&  !readable && notAddress && <p className="asset-list__said" role="alert">{notAddress}</p>}
                {results.length === 0 &&  !readable && !notAddress && <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13, overflowWrap: 'anywhere' }}>No matches for “{q}”{stocks.missing ? ' among currencies and coins' : ''}.</div>}
                {/* (not found isn't "no such stock" while there is no list of them) */}
                {stocks.missing && !readable && !notAddress && <p className="asset-list__said asset-list__said--quiet" role="status">
                  {stocks.missing === 'loading' ? 'The list of stocks and funds is loading.' : 'The list of stocks and funds couldn’t be loaded. The app keeps trying.'}
                </p>}
              </div>
            ) : (
              <>
                <div className="pop-label">Popular</div>
                <div className="asset-grid">
                  {POPULAR.map((a) => {
                    const c = assetColor(a.code);
                    return (
                      <div className="asset-card" key={a.code} onClick={() => pick(a)}>
                        <CoinChip className="asset-card__ico" code={a.code} kind={a.kind} color={c} />
                        <span className="asset-card__code">{a.code}</span>
                        <span className="asset-card__name">{KIND_LABEL[a.kind]}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="pop-label pop-label--next">From a wallet or exchange</div>
                <button className="connect-cta" onClick={() => track('')}>
                  <span className="connect-cta__ico"><AddressesIcon /></span>
                  <span className="connect-cta__main"><b>Add a wallet</b><small>{byIts}</small></span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button className="connect-cta" onClick={() => onSettings(null)}>
                  <span className="connect-cta__ico">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" /></svg>
                  </span>
                  <span className="connect-cta__main"><b>Connect a source</b><small>Binance, MetaMask and more</small></span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                {!props.anyAssetExist && (
                  <p className="import-hint">
                    Have a backup token?{' '}
                    <button className="import-hint__link" onClick={() => onSettings('import')}>Import it</button>
                  </p>
                )}
              </>
            )}
            <div className="dialog__actions">
              <button className="btn" onClick={close}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <h3 id="edit-title">{editing ? 'Edit holding' : 'New asset'}</h3>
            <div className="sel-chip">
              <CoinChip className="sel-chip__ico" code={cur} kind={kind} color={color} />
              <div className="sel-chip__main">
                <div className="sel-chip__code" title={cur}>{cur} <span style={{ color: 'var(--ink-3)', fontWeight: 400, fontSize: 12 }}>· {stock?.type === 'etf' ? 'fund' : kind}</span></div>
                <div className="sel-chip__name">{newName || defaultName}</div>
              </div>
              {!editing && <button className="sel-chip__change" onClick={back}>Change</button>}
            </div>
            <div className="field">
              <label>{kind === 'stock' ? 'How many' : 'Amount'}</label>
              <AmountInput
                value={newAmount ?? ''}
                scale={scale}
                currencyScale={currencyScale}
                currency={cur}
                placeholder={(scale ? '0.' + '0'.repeat(Math.min(scale, 2)) : '0') + ' ' + cur}
                className={amountError ? 'invalid' : ''}
                invalid={!!amountError}
                autoFocus
                onChange={(v) => { setAmountError(null); setNewAmount(v); }}
              />
              {amountError && <small className="hint hint--error" role="alert">{AMOUNT_ERROR_TEXT[amountError]}</small>}
              {kind === 'stock' && <StockWorth ticker={cur} amount={newAmount ?? ''} priceService={props.priceService} pricePending={props.pricePending} />}
            </div>
            <div className="field">
              <label>Name</label>
              {/* No maxLength: it counts UTF-16 units (an emoji is 2), unlike the 40-character rule in
                  validateAssetName. A live counter near the limit + the save check cover it instead. */}
              <input
                value={newName ?? ''}
                className={nameError ? 'invalid' : ''}
                aria-invalid={!!nameError}
                onChange={(e) => { setNameError(null); setNewName(e.target.value); }}
                placeholder={defaultName}
              />
              {nameError
                ? <small className="hint hint--error" role="alert">{NAME_ERROR_TEXT[nameError]}</small>
                : <small className="hint">
                    Shown as the label in your holdings list.
                    {nameLength > MAX_ASSET_NAME_LENGTH - 10 && <> {nameLength}/{MAX_ASSET_NAME_LENGTH}</>}
                  </small>}
            </div>
            <div className="field">
              <label>Group</label>
              <GroupPicker value={shownGroup} sources={sources} own={own} onChange={setGroup}
                           typed={groupTyped} onType={(t) => { setGroupError(null); setGroupTyped(t); }}
                           open={groupOpen} onOpen={setGroupOpen} invalid={groupError !== null} />
              {groupError
                ? <small className="hint hint--error" role="alert">
                    {groupError === 'wallet' ? 'Browser wallets and addresses list only what they hold: call the group another name.' : NAME_ERROR_TEXT['too-long']}
                  </small>
                : <small className="hint">
                    {groupTyped !== null ? 'A group of your own. It goes once nothing is in it.' : kind === 'stock' ? 'Where it\'s listed. The price updates by itself; how many you hold doesn\'t.'
                        : 'Where it\'s listed. Balances you type in don\'t update by themselves.'}
                    {groupNameLength > MAX_ASSET_NAME_LENGTH - 10 && <> {groupNameLength}/{MAX_ASSET_NAME_LENGTH}</>}
                  </small>}
            </div>
            <div className="dialog__actions">
              <button className="btn" onClick={close}>Cancel</button>
              <button className="btn btn--p" onClick={save}>{editing ? 'Save' : 'Add asset'}</button>
            </div>
          </>
        )}
      </div>
      {askReal && <RealWalletNeeded what="an address of your own" onStay={() => setAskReal(false)} />}
    </div>
  );
}
