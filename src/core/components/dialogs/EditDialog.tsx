// components/dialogs/EditDialog.tsx — add / edit a manual asset (new look, old mechanics).
// Drives the real ColdWallet new-asset state (Props) + setUserData. Two add stages:
// pick currency → details; edit jumps straight to details.
import React, { useEffect, useState } from 'react';
import AmountInput from './AmountInput';
import Props from '../Props';
import type { CurrencyChoice } from '../../services/CurrencyService';
import AssetDTO from '../../domain/AssetDTO';
import { kindOf, typeOf, type CurrencyKind, type CurrencyPick } from '../../domain/currencyKind';
import uuidGenerator from '../../utils/uuidGenerator';
import {
  AMOUNT_ERROR_TEXT, MAX_ASSET_NAME_LENGTH, MAX_SCALE, NAME_ERROR_TEXT, amountScale,
  defaultAssetName, normalizeAmount, validateAmount, validateAssetName, type AmountError, type NameError,
} from '../../utils/amount';
import { assetColor } from '../../ui/visual';
import { CoinChip } from '../dashboard/AssetIcon';

const POPULAR: CurrencyPick[] = [
  { code: 'USD', kind: 'fiat' }, { code: 'EUR', kind: 'fiat' }, { code: 'UAH', kind: 'fiat' },
  { code: 'USDT', kind: 'crypto' }, { code: 'BTC', kind: 'crypto' }, { code: 'ETH', kind: 'crypto' },
];
const KIND_LABEL: Record<CurrencyKind, string> = { fiat: 'Fiat', crypto: 'Crypto' };

/** The currencies the search finds, by code or by name: the code itself first, then codes that start
 *  with the query, then codes that have it, then names (so "eth" finds ETH before the many coins
 *  named "…ETH"), each in the list's order. */
function searchCurrencies(options: CurrencyChoice[], query: string, limit = 60): CurrencyChoice[] {
  const q = query.toLowerCase();
  const rank = (o: CurrencyChoice): number => {
    const code = o.code.toLowerCase();
    if (code === q) return 0;
    if (code.startsWith(q)) return 1;
    if (code.includes(q)) return 2;
    return o.name?.toLowerCase().includes(q) ? 3 : -1;
  };
  return options
    .map((o) => ({ o, r: rank(o) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r)
    .slice(0, limit)
    .map((x) => x.o);
}

export default function EditDialog({ props }: { props: Props }) {
  const editing = props.assetToEdit;
  const currency = editing ? editing.currency : props.newAssetCurrency?.code;
  const stage: 'pick' | 'details' = currency ? 'details' : 'pick';
  // what the holding is: its own type, or what was picked (ALL is the lek and a coin)
  const kind: CurrencyKind = editing ? kindOf(editing) : props.newAssetCurrency?.kind ?? 'crypto';
  const [q, setQ] = useState('');
  const [amountError, setAmountError] = useState<AmountError | null>(null);
  const [nameError, setNameError] = useState<NameError | null>(null);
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
  const nameLength = Array.from((props.newAssetName ?? '').replace(/\s+/g, ' ').trim()).length;

  // default the name when first entering the details stage for a brand-new asset
  useEffect(() => {
    if (!editing && currency && props.newAssetName == null) {
      props.setNewAssetName(defaultAssetName(currency));
    }
    // eslint-disable-next-line
  }, [editing, currency]);

  function close() {
    props.stateReset();
  }
  function pick(picked: CurrencyPick) {
    props.setNewAssetCurrency({ code: picked.code, kind: picked.kind });
    props.setShowCreateNewAssetWindow(false);
    // warm up a coin's price before the asset is even saved, so its USD value is ready (fiat is
    // priced from the rates)
    if (picked.kind === 'crypto') props.prefetchPrice(picked.code);
  }
  function back() {
    props.setNewAssetCurrency(null);
    props.setNewAssetName(null);
    props.setNewAssetAmount(null);
    // don't carry the previous currency's errors into the next one
    setAmountError(null);
    setNameError(null);
    props.setIsNewAssetAmountInvalid(false);
    props.setIsNewAssetNameInvalid(false);
  }
  function save() {
    // Validate AND canonicalise: the stored amount is rounded to the currency's precision with
    // trailing zeros stripped, the name is trimmed — so "1,012.000…000" is saved as "1012".
    const amount = validateAmount(props.newAssetAmount, scale);
    const name = validateAssetName(props.newAssetName);
    setAmountError(amount.ok ? null : amount.error);
    setNameError(name.ok ? null : name.error);
    if (!amount.ok) props.setIsNewAssetAmountInvalid(true);
    if (!name.ok) props.setIsNewAssetNameInvalid(true);
    if (!amount.ok || !name.ok) return;

    // Stored precision follows the value actually saved: the currency's scale, or more only if this
    // value itself has more decimals (a kept legacy amount) — never the replaced value's decimals.
    const savedDecimals = (amount.value.split('.')[1] ?? '').length;
    const savedScale = Math.min(MAX_SCALE, Math.max(currencyScale, savedDecimals));

    const userDataNew = { ...props.userData };
    if (!userDataNew.assets) userDataNew.assets = [];
    if (editing) {
      userDataNew.assets = userDataNew.assets.map((a) =>
        a.id === editing.id
          ? new AssetDTO(editing.id, editing.currency, amount.value, name.value, savedScale, editing.type)
          : a);
    } else {
      const asset = new AssetDTO(uuidGenerator.generateUUID(), currency as string, amount.value, name.value, savedScale, typeOf(kind));
      userDataNew.assets = [asset, ...userDataNew.assets];
    }
    props.setUserData(userDataNew);
    props.stateReset();
  }

  const results = q ? searchCurrencies(props.currencyOptions(), q) : [];

  const cur = (currency || '') as string;
  const color = assetColor(cur);

  return (
    <div className="scrim" onClick={close}>
      <div className="dialog" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        {stage === 'pick' ? (
          <>
            <h3>Add asset</h3>
            <div className="asset-search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
              <input placeholder="Search all currencies & coins…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            </div>
            {/* reference, not news: no live region, which would read out every percent while typing */}
            {q && props.refresh.coinGeckoCatalogue && props.refresh.coinGeckoCatalogue.total > 0 && (
              <p className="asset-hint">
                Prices of less common coins are still loading
                ({Math.floor(props.refresh.coinGeckoCatalogue.done * 100 / props.refresh.coinGeckoCatalogue.total)}%).
              </p>
            )}
            {q ? (
              <div className="asset-list">
                {results.map((o) => {
                  const c = assetColor(o.code);
                  return (
                    <div className="asset-li" key={o.kind + ':' + o.code} onClick={() => pick(o)}>
                      <CoinChip className="asset-li__ico" code={o.code} kind={o.kind} color={c} />
                      <div className="asset-li__main">
                        <div className="asset-li__code" title={o.code}>{o.code}</div>
                        <div className="asset-li__name">{o.name || o.code}</div>
                      </div>
                      <span className="asset-li__kind">{KIND_LABEL[o.kind]}</span>
                    </div>
                  );
                })}
                {results.length === 0 && <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13 }}>No matches for “{q}”.</div>}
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
                <button className="connect-cta" onClick={() => { props.stateReset(); props.setShowConfigsWindow(true); }}>
                  <span className="connect-cta__ico">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" /></svg>
                  </span>
                  <span className="connect-cta__main"><b>Connect an exchange or wallet</b><small>Auto-sync balances from Binance, OKX, MetaMask…</small></span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                {!props.anyAssetExist && (
                  <p className="import-hint">
                    Have a backup token?{' '}
                    <button className="import-hint__link" onClick={() => {
                      props.stateReset();
                      props.setShowConfigsWindow(true);
                      props.setImportOrExportSettingRequested('import');
                    }}>Import it</button>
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
            <h3>{editing ? 'Edit holding' : 'New asset'}</h3>
            <div className="sel-chip">
              <CoinChip className="sel-chip__ico" code={cur} kind={kind} color={color} />
              <div className="sel-chip__main">
                <div className="sel-chip__code" title={cur}>{cur} <span style={{ color: 'var(--ink-3)', fontWeight: 400, fontSize: 12 }}>· {kind}</span></div>
                <div className="sel-chip__name">{props.newAssetName || defaultAssetName(cur)}</div>
              </div>
              {!editing && <button className="sel-chip__change" onClick={back}>Change</button>}
            </div>
            <div className="field">
              <label>Amount</label>
              <AmountInput
                value={props.newAssetAmount ?? ''}
                scale={scale}
                currencyScale={currencyScale}
                currency={cur}
                placeholder={(scale ? '0.' + '0'.repeat(Math.min(scale, 2)) : '0') + ' ' + cur}
                className={props.isNewAssetAmountInvalid ? 'invalid' : ''}
                invalid={!!amountError}
                autoFocus
                onChange={(v) => { props.setIsNewAssetAmountInvalid(false); setAmountError(null); props.setNewAssetAmount(v); }}
              />
              {amountError && <small className="hint hint--error" role="alert">{AMOUNT_ERROR_TEXT[amountError]}</small>}
            </div>
            <div className="field">
              <label>Name</label>
              {/* No maxLength: it counts UTF-16 units (an emoji is 2), unlike the 40-character rule in
                  validateAssetName. A live counter near the limit + the save check cover it instead. */}
              <input
                value={props.newAssetName ?? ''}
                className={props.isNewAssetNameInvalid ? 'invalid' : ''}
                aria-invalid={!!nameError}
                onChange={(e) => { props.setIsNewAssetNameInvalid(false); setNameError(null); props.setNewAssetName(e.target.value); }}
                placeholder={defaultAssetName(cur)}
              />
              {nameError
                ? <small className="hint hint--error" role="alert">{NAME_ERROR_TEXT[nameError]}</small>
                : <small className="hint">
                    Shown as the label in your holdings list.
                    {nameLength > MAX_ASSET_NAME_LENGTH - 10 && <> {nameLength}/{MAX_ASSET_NAME_LENGTH}</>}
                  </small>}
            </div>
            <div className="dialog__actions">
              <button className="btn" onClick={close}>Cancel</button>
              <button className="btn btn--p" onClick={save}>{editing ? 'Save' : 'Add asset'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
