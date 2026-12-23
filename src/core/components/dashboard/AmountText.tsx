// components/dashboard/AmountText.tsx — renders a native holding amount (value + nbsp + ticker), honouring
// the privacy mask and the "<0.01 TICKER" sub-value floor. Shared by the sidebar row and the
// delete dialog so both stay consistent.
import React from 'react';
import { NumericFormat } from 'react-number-format';
import { AMOUNT_MASK, sciAmountText, shortAmountText, type AmountParts } from '../../ui/format';
import { isLongCode } from '../../ui/visual';
import RollingNumber from './RollingNumber';

const NBSP = '\u00a0'; // a no-break space: the number and its ticker never part

// The ticker gets its own span so long tickers (CoinGecko has 38-char ones) can end in "…"
// without eating the amount itself; the full ticker is in its tooltip, where it may be cut (one of up to
// SHORT_CODE characters always fits in .amt-code's 7em: a tooltip would only say it again).
// A long ticker (which the row's name keeps whole, see rowName) may give way before the number does.
const SHORT_CODE = 6;
const Code = ({ code }: { code: string }) =>
  <span className={'amt-code' + (isLongCode(code) ? ' amt-code--long' : '')}
    title={Array.from(code).length > SHORT_CODE ? code : undefined}>{code}</span>;

// The space between them is an element of its own: in the row's flex line a bare text node of it
// would be dropped.
const Sep = () => <span className="amt-sep">{NBSP}</span>;

// The number has its own span too: where the line is too short, the number ends in "…", never the
// ticker (a row's name doesn't repeat the currency, so the amount is where it shows).
const Num = ({ children, className = '' }: { children: React.ReactNode; className?: string }) =>
  <span className={('amt-num ' + className).trim()}>{children}</span>;

export default function AmountText({ amt, code, hidden }: { amt: AmountParts; code: string; hidden: boolean }) {
  if (hidden) return <><Num>{AMOUNT_MASK}</Num><Sep /><Code code={code} /></>;
  if (amt.floor) return <><Num>{amt.value}</Num><Sep /><Code code={code} /></>;
  const sci = sciAmountText(amt.value);
  if (sci) {
    // e.g. 1234567890123456789012345 → "1.23e24": a cut-off "1,234,567,890,12…" would misread the
    // magnitude; the exact value stays in the tooltip.
    return <><Num><span title={amt.value}>{sci}</span></Num><Sep /><Code code={code} /></>;
  }
  const full = <NumericFormat displayType="text" thousandSeparator valueIsNumericString decimalScale={amt.decimalScale} value={amt.value} renderText={(v) => <RollingNumber text={v} />} />;
  const short = shortAmountText(amt.value);
  if (short) {
    // From 9 integer digits: written out on a wide screen, shortened on a phone ("123.45M", the
    // exact value in its tooltip), where the written-out one would be cut and read as less.
    return (
      <>
        <Num className="amt-full">{full}</Num>
        <Num className="amt-short"><span title={amt.value}>{short}</span></Num>
        <Sep /><Code code={code} />
      </>
    );
  }
  return <><Num>{full}</Num><Sep /><Code code={code} /></>;
}
