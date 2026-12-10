// components/dashboard/ChangePeriods.tsx — the periods of Allocation's change view (24h, 7d…), on the
// dashboard and in the expanded view. Those there is no history for yet can't be chosen; the one shown says
// what it is over where the history is shorter ("3d" for 7 days), as the change of the total does.
import React from 'react';
import { CHANGE_PERIODS, type ChangePeriod, type TotalChange } from '../../history/totalChange';

export default function ChangePeriods({ changes, shown, onChoose, className = 'seg seg--xs seg--periods', ghost = false }: {
  /** the change of the total over each period there is history for (totalChanges) */
  changes: TotalChange[];
  /** the one shown (shownChange) */
  shown: TotalChange | null;
  onChoose: (period: ChangePeriod) => void;
  className?: string;
  /** a copy that is never seen, only measured: the dashboard's other views size their switch by it (see
   *  useHeadFit) */
  ghost?: boolean;
}) {
  return (
    // ("Heatmap over": while they are shown, they stand for its button, which says the heatmap is the view)
    <div className={className} role={ghost ? undefined : 'group'} aria-label={ghost ? undefined : 'Heatmap over'} aria-hidden={ghost || undefined}>
      {CHANGE_PERIODS.map((p) => {
        const on = shown?.period === p.key;
        // each by what it is over: 7 days stands for 2 to 7, and is "2d" while the history is 2 days long,
        // chosen or not (a button saying 7d that turns into 2d once tapped promised more than it had)
        const rung = (on && shown ? shown : changes.find((c) => c.period === p.key))?.rung ?? p;
        return (
          <button key={p.key} className={on ? 'on' : ''} disabled={!changes.some((c) => c.period === p.key)}
                  title={'Change over ' + rung.label}
                  aria-pressed={ghost ? undefined : on} tabIndex={ghost ? -1 : undefined} onClick={ghost ? undefined : () => onChoose(p.key)}>
            {rung.key}
          </button>
        );
      })}
    </div>
  );
}
