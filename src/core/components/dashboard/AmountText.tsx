// components/dashboard/AmountText.tsx — renders a native holding amount (value + nbsp + ticker), honouring
// the privacy mask and the "<0.01 TICKER" sub-value floor. Shared by the sidebar row and the
// delete dialog so both stay consistent.
import React from 'react';
import { NumericFormat } from 'react-number-format';
import { AMOUNT_MASK, bigAmountText, type AmountParts } from '../../ui/format';
import { isLongCode } from '../../ui/visual';
import RollingNumber from './RollingNumber';

const NBSP = '\u00a0'; // a no-break space: the number and its ticker never part

// The ticker gets its own span so long tickers (CoinGecko has 38-char ones) can end in "…"
// without eating the amount itself; the full ticker is in its tooltip.
// A long ticker (which the row's name keeps whole, see rowName) may give way before the number does.
const Code = ({ code }: { code: string }) =>
  <span className={'amt-code' + (isLongCode(code) ? ' amt-code--long' : '')} title={code}>{code}</span>;

// The space between them is an element of its own: in the row's flex line a bare text node of it
// would be dropped.
const Sep = () => <span className="amt-sep">{NBSP}</span>;

// The number has its own span too: where the line is too short, the number ends in "…", never the
// ticker (a row's name doesn't repeat the currency, so the amount is where it shows).
const Num = ({ children }: { children: React.ReactNode }) => <span className="amt-num">{children}</span>;

export default function AmountText({ amt, code, hidden }: { amt: AmountParts; code: string; hidden: boolean }) {
  if (hidden) return <><Num>{AMOUNT_MASK}</Num><Sep /><Code code={code} /></>;
  if (amt.floor) return <><Num>{amt.value}</Num><Sep /><Code code={code} /></>;
  const big = bigAmountText(amt.value);
  if (big) {
    // e.g. 123456789 → "123.45M", 1234567890123456789012345 → "1.23e24": a cut-off
    // "1,234,567,890,12…" would misread the magnitude; the exact value stays in the tooltip.
    return <><Num><span title={amt.value}>{big}</span></Num><Sep /><Code code={code} /></>;
  }
  return (
    <>
      <Num><NumericFormat displayType="text" thousandSeparator valueIsNumericString decimalScale={amt.decimalScale} value={amt.value} renderText={(v) => <RollingNumber text={v} />} /></Num>
      <Sep /><Code code={code} />
    </>
  );
}
