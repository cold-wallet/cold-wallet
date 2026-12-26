// components/dialogs/ConfirmDelete.tsx — delete-confirm modal (new look, old delete mechanics).
import React, { useRef } from 'react';
import Props from '../Props';
import type AssetDTO from '../../domain/AssetDTO';
import { kindOf } from '../../domain/currencyKind';
import { amountDisplay } from '../../ui/format';
import { useMoney } from '../dashboard/useMoney';
import AmountText from '../dashboard/AmountText';
import { displayScale, isPriced, unitUsdOf } from '../../ui/portfolio';
import { assetColor } from '../../ui/visual';
import { CoinChip } from '../dashboard/AssetIcon';
import PendingValue from '../dashboard/PendingValue';
import useBackCloses from '../../utils/useBackCloses';

export type ConfirmDeleteProps = Pick<Props, 'changeUserData' | 'hideAmounts' | 'priceService' | 'pricePending'>;

export default function ConfirmDelete({ props, asset: a, onClose }: { props: ConfirmDeleteProps; asset: AssetDTO; onClose: () => void }) {
  const money = useMoney();
  const color = assetColor(a.currency);
  const kind = kindOf(a);
  const usd = props.priceService.usdOf(a.currency, kind, +a.amount);
  const priced = isPriced(a.currency, props.priceService, kind);
  const amt = amountDisplay(a.amount, displayScale(a, props.priceService), unitUsdOf(a, props.priceService));
  const hidden = props.hideAmounts;

  function cancel() {
    onClose();
  }
  // (Back and Escape cancel; Tab stays in it)
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(cancel, false, box);
  function confirm() {
    props.changeUserData((now) => ({ ...now, assets: now.assets.filter((x) => x.id !== a.id) }));
    // deleting the last holding leaves the empty dashboard, which offers ways to add one
    onClose();
  }

  return (
    <div className="scrim" onClick={cancel}>
      <div className="dialog confirm" style={{ width: 380 }} ref={box} tabIndex={-1} role="alertdialog" aria-modal="true"
           aria-labelledby="del-title" onClick={(e) => e.stopPropagation()}>
        <div className="confirm__ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
        </div>
        <h3 id="del-title">Delete asset?</h3>
        <p className="confirm__text">This removes <b style={{ color: 'var(--ink)' }}>{a.normalizedName}</b> from your portfolio. This can&apos;t be undone.</p>
        {/* Amount and USD value on two lines next to the chip, each cut with "…" (full value in the
            tooltip), so a large amount can't push the chip out of the box or the value past it. */}
        <div className="confirm__asset">
          <CoinChip className="del-ico" code={a.currency} kind={kind} color={color}
                    style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 600, flex: 'none' }} />
          <div className="confirm__amounts">
            <span className="num confirm__amt" title={hidden ? undefined : `${a.amount} ${a.currency}`}>
              <AmountText amt={amt} code={a.currency} hidden={hidden} />
            </span>
            {/* an unknown price is not $0.00 */}
            {priced
              ? <span className="num confirm__usd" title={hidden ? undefined : money.fmt(usd)}>{!hidden && props.priceService.isApproximate(a.currency, kind) && '≈\u00A0'}{money.mask(usd, hidden)}</span>
              : <span className="confirm__usd">{props.pricePending(a.currency, kind) ? <PendingValue /> : 'no price'}</span>}
          </div>
        </div>
        <div className="dialog__actions">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn btn--danger" onClick={confirm}>Delete</button>
        </div>
      </div>
    </div>
  );
}
