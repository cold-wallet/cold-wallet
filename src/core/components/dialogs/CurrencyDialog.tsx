// components/dialogs/CurrencyDialog.tsx — the currency the dashboard's sums are shown in, picked from
// those the history keeps rates of (see ui/money): USD, EUR, UAH and the wallet's own on top, then the
// rest. The pick is kept with the wallet (UserSettings.totalCurrency), so its backups take it along.
import React, { useEffect, useRef, useState } from 'react';
import fiatCurrencies from '../../fiatCurrencies';
import type { CurrencyPick } from '../../domain/currencyKind';
import { SHOWN_COINS, SHOWN_FIAT, USD } from '../../ui/money';
import { assetColor } from '../../ui/visual';
import { CoinChip } from '../dashboard/AssetIcon';
import keepTabInside from '../../utils/keepTabInside';
import useBackCloses from '../../utils/useBackCloses';

const COIN_NAMES: Record<string, string> = { BTC: 'Bitcoin', ETH: 'Ethereum' };
const FIRST: CurrencyPick[] = [USD, { code: 'EUR', kind: 'fiat' }, { code: 'UAH', kind: 'fiat' }];

const same = (a: CurrencyPick, b: CurrencyPick) => a.code === b.code && a.kind === b.kind;
const nameOf = (c: CurrencyPick) => (c.kind === 'crypto' ? COIN_NAMES[c.code] : fiatCurrencies.getByStringCode(c.code)?.name) || c.code;

/** USD, EUR, UAH, then the wallet's own (`held`, of those sums can be shown in), then the rest: the coins,
 *  then the fiat by code */
function currencyOrder(held: CurrencyPick[]): { top: CurrencyPick[]; rest: CurrencyPick[] } {
  const all: CurrencyPick[] = [USD, ...SHOWN_COINS.map((code): CurrencyPick => ({ code, kind: 'crypto' })),
    ...[...SHOWN_FIAT].sort().map((code): CurrencyPick => ({ code, kind: 'fiat' }))];
  const top: CurrencyPick[] = [];
  [...FIRST, ...held].forEach((c) => {
    if (all.some((a) => same(a, c)) && !top.some((t) => same(t, c))) top.push(c);
  });
  return { top, rest: all.filter((a) => !top.some((t) => same(t, a))) };
}

export default function CurrencyDialog({ current, held, hasRate, onPick, onClose }: {
  /** the currency the sums are shown in now */
  current: CurrencyPick;
  /** the currencies of the wallet's holdings */
  held: CurrencyPick[];
  /** a rate for it is known: sums can be shown in it now */
  hasRate: (c: CurrencyPick) => boolean;
  onPick: (c: CurrencyPick) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useBackCloses(onClose);
  const close = useRef(onClose);
  close.current = onClose;
  // once, on opening: the keyboard goes to the currency picked (not to the search, which would bring up
  // a phone's keyboard), Escape closes it, Tab stays in it, and what is typed goes to the search; on
  // closing, back where it was (the total)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('.cur-li--on:not(:disabled)')
      ?? box.current?.querySelector<HTMLElement>('.cur-li:not(:disabled)') ?? box.current;
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close.current();
      } else if (keepTabInside(e, box.current)) {
        e.stopImmediatePropagation();
      } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey
          && search.current && document.activeElement !== search.current) {
        // a letter typed while a currency has the keyboard starts the search (a space still presses it)
        e.preventDefault();
        search.current.focus();
        setQ((v) => v + e.key);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);
  const { top, rest } = currencyOrder(held);
  const query = q.trim().toLowerCase();
  const matches = (c: CurrencyPick) => !query || c.code.toLowerCase().includes(query) || nameOf(c).toLowerCase().includes(query);

  const item = (c: CurrencyPick) => {
    const on = same(c, current);
    const rate = hasRate(c);
    return (
      <button type="button" key={c.kind + ':' + c.code} className={'asset-li cur-li' + (on ? ' cur-li--on' : '')}
              disabled={!rate} aria-pressed={on} onClick={() => onPick(c)}>
        <CoinChip className="asset-li__ico" code={c.code} kind={c.kind} color={assetColor(c.code)} />
        <span className="asset-li__main">
          <span className="asset-li__code">{c.code}</span>
          <span className="asset-li__name">{nameOf(c)}</span>
        </span>
        {!rate ? <span className="cur-li__note">no rate yet</span> : on && (
          <svg className="cur-li__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
        )}
      </button>
    );
  };
  const shownTop = top.filter(matches);
  const shownRest = rest.filter(matches);

  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog" style={{ width: 420 }} role="dialog" aria-modal="true" aria-label="Show amounts in" ref={box} tabIndex={-1}
           onClick={(e) => e.stopPropagation()}>
        <h3>Show amounts in</h3>
        <div className="asset-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
          <input ref={search} placeholder="Search currencies…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search currencies" />
        </div>
        <div className="asset-list cur-list">
          {shownTop.map(item)}
          {shownTop.length > 0 && shownRest.length > 0 && <div className="cur-list__sep" role="separator" />}
          {shownRest.map(item)}
          {!shownTop.length && !shownRest.length && <div className="cur-list__none">No matches for “{q}”.</div>}
        </div>
        <div className="dialog__actions">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
