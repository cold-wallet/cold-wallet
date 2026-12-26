// components/dialogs/StockWorth.tsx — under "How many" of a stock: what that many are worth now, and one of them.
import React from 'react';
import type Props from '../Props';
import { isPriced } from '../../ui/portfolio';
import { useMoney } from '../dashboard/useMoney';
import PendingValue from '../dashboard/PendingValue';

export default function StockWorth({ ticker, amount, priceService, pricePending }: {
  ticker: string;
  /** as typed; not a number yet: only what one costs */
  amount: string;
} & Pick<Props, 'priceService' | 'pricePending'>) {
  const money = useMoney();
  if (!isPriced(ticker, priceService, 'stock')) {
    return <small className="hint stock-worth">{pricePending(ticker, 'stock') ? <>Price <PendingValue /></> : 'No price for it now.'}</small>;
  }
  const about = priceService.isApproximate(ticker, 'stock');
  const each = money.fmt(priceService.usdOf(ticker, 'stock'));
  const many = Number(amount) > 0 ? money.fmt(priceService.usdOf(ticker, 'stock', Number(amount))) : null;
  return (
    <small className="hint stock-worth">
      {many && <><b>{about && '≈\u00A0'}{many}</b> · </>}{about && 'about '}{each} each
      {about && <span className="stock-worth__why">Its price is approximate: little of it is traded where the app looks.</span>}
    </small>
  );
}
