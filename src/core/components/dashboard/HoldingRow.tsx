// components/dashboard/HoldingRow.tsx — one holding in the sidebar list (new design .row/.coin).
// One line: the holding's name (without the currency, which the amount shows) and its amounts.
// Manual holdings get edit/delete on hover; synced ones only a targeted refresh button, when the
// source can load part of an account (Binance, OKX, MetaMask). The buttons take the end of the name
// column, never the amounts' room.
import React from 'react';
import RefreshButton from './RefreshButton';
import type { ButtonView } from '../../refresh/describe';
import type { RefreshStatus } from '../../refresh/refreshState';
import { RefreshStore, useRefreshStatus } from '../../refresh/useRefreshTracker';

/** for rows without a refresh button: a status that never changes */
const NOTHING: RefreshStatus = {};
const NO_REFRESH: RefreshStore = { current: () => NOTHING, subscribe: () => () => undefined };
import { amountDisplay } from '../../ui/format';
import { useMoney } from './useMoney';
import AmountText from './AmountText';
import PendingValue from './PendingValue';
import RollingNumber from './RollingNumber';
import { APPROXIMATE, holdingNetwork, holdingRowName, MANUAL_SOURCE } from '../../ui/visual';
import { CoinChip, SourceMark } from './AssetIcon';
import type { Valued } from '../../ui/portfolio';

interface HoldingRowProps {
  h: Valued;
  hidden: boolean;
  active: boolean;
  onSelect: (id: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  /** the coin's or currency's full name ("Bitcoin"), for a holding whose name is only its code */
  fullName?: string;
  /** this holding's refresh button (none: its source loads everything at once) */
  refresh?: { store: RefreshStore; view: (status: RefreshStatus, now: number) => ButtonView; onClick: () => void };
}

export default function HoldingRow({ h, hidden, active, onSelect, onEdit, onDelete, fullName, refresh }: HoldingRowProps) {
  const a = h.asset;
  const money = useMoney();
  const amt = amountDisplay(a.amount, h.scale, h.unitUsd);
  // a holding being refreshed (or failing) keeps its buttons visible, not only on hover
  const status = useRefreshStatus(refresh?.store ?? NO_REFRESH);
  const view = refresh?.view(status, Date.now());
  const busy = !!view && (view.spinning || view.tone !== 'idle');
  // an address's holding: the badge is its network's (its source is the group it is listed under)
  const network = holdingNetwork(a);
  return (
    <div
      className={'row' + (active ? ' is-active' : '') + (busy ? ' row--busy' : '')}
      onClick={() => onSelect(h.id)}
      // reachable from the keyboard: Tab to it, Enter or Space opens its actions (on a phone's layout
      // the strip below; on a wide screen focusing it shows the buttons, as hovering does)
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onSelect(h.id);
      }}
    >
      {/* (no tooltips here: the row's text says it. The network's badge keeps its own, as nothing else on the row
          names it; a source's badge says what its group's header does) */}
      <CoinChip className="coin" code={h.code} kind={h.kind} color={h.color} text={h.sym}>
        {network
          ? <SourceMark className="coin__src" icon={network.icon} mark={network.name[0]} tint="#9aa7b8" title={network.name} label={'on ' + network.name} />
          // (one typed in, listed in a source's group: Cash / Manual's badge, it isn't updated from the source)
          : h.manual
            ? <SourceMark className="coin__src" icon={null} mark={MANUAL_SOURCE.mark} tint={MANUAL_SOURCE.tint} />
            : <SourceMark className="coin__src" icon={h.source.badge ?? h.source.icon} mark={h.source.mark} tint={h.source.tint} />}
      </CoinChip>
      <div className="row__main">
        <span className="row__name">{holdingRowName(a, h.code, fullName)}</span>
        {(h.manual || refresh) && (
          <div className="row__actions">
            {h.manual ? (
              <>
                <button className="act" title="Edit" onClick={(e) => { e.stopPropagation(); onEdit(); }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                </button>
                <button className="act del" title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                </button>
              </>
            ) : refresh && (
              <RefreshButton className="act refresh" label={'Refresh ' + h.code} store={refresh.store} view={refresh.view} onClick={refresh.onClick} />
            )}
          </div>
        )}
      </div>
      <div className="row__end">
        {/* The holding in its own currency comes first, its USD equivalent under it. The classes
            stay by position (row__usd = the bold top line, row__amt = the muted second line) so
            each line keeps its look; only the content swapped. */}
        <div className="row__usd num">
          <AmountText amt={amt} code={h.code} hidden={hidden} />
        </div>
        {/* never "$0.00" for a holding whose price isn't known: that would read as worthless */}
        {h.priced
          ? <div className="row__amt num" title={h.approx ? APPROXIMATE : undefined}>{h.approx && !hidden && '≈\u00A0'}<RollingNumber text={money.mask(h.usd, hidden)} /></div>
          : h.pending
            ? <div className="row__amt"><PendingValue /></div>
            : <div className="row__amt row__amt--noprice">no price</div>}
      </div>
      {/* A phone has no hover: a tap on the row opens its actions here, under it (the phone layout
          shows this strip; a wider screen has the hover buttons above). A synced holding's strip
          shows on a wide screen too, saying where it comes from: it has no buttons to hover. */}
      {active && (
        <div className={'row__more' + (h.manual ? '' : ' row__more--synced')} onClick={(e) => e.stopPropagation()}>
          {h.manual ? (
            <>
              <button type="button" className="btn row__btn" onClick={onEdit}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                Edit
              </button>
              <button type="button" className="btn row__btn row__btn--del" onClick={onDelete}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                Delete
              </button>
            </>
          ) : (
            <>
              <span className="row__synced">Synced from {h.source.label}{network ? ` on ${network.name}` : ''}, updates automatically</span>
              {refresh && (
                <RefreshButton className="act refresh" label={'Refresh ' + h.code} store={refresh.store} view={refresh.view} onClick={refresh.onClick} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
