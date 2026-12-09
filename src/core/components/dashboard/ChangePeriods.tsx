// components/dashboard/ChangePeriods.tsx — the periods of Allocation's change view (24h, 7d…), on the
// dashboard and in the expanded view. Those there is no history for yet can't be chosen; the one shown says
// what it is over where the history is shorter ("3d" for 7 days), as the change of the total does.
import React from 'react';
import { CHANGE_PERIODS, type ChangePeriod, type TotalChange } from '../../history/totalChange';

export default function ChangePeriods({ changes, shown, onChoose, className = 'seg seg--xs seg--periods', style, buttonStyle }: {
  /** the change of the total over each period there is history for (totalChanges) */
  changes: TotalChange[];
  /** the one shown (shownChange) */
  shown: TotalChange | null;
  onChoose: (period: ChangePeriod) => void;
  className?: string;
  style?: React.CSSProperties;
  buttonStyle?: React.CSSProperties;
}) {
  return (
    <div className={className} style={style} role="group" aria-label="Change over">
      {CHANGE_PERIODS.map((p) => {
        const on = shown?.period === p.key;
        return (
          <button key={p.key} className={on ? 'on' : ''} style={buttonStyle} disabled={!changes.some((c) => c.period === p.key)}
                  title={'Change over ' + (on && shown ? shown.rung.label : p.label)}
                  aria-pressed={on} onClick={() => onChoose(p.key)}>
            {on && shown ? shown.rung.key : p.key}
          </button>
        );
      })}
    </div>
  );
}
