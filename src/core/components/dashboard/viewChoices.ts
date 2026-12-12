// components/dashboard/viewChoices.ts — the choices Allocation's views have of their own, as their button and
// menu say them (ChoiceMenu): the heatmap's period, what the History view draws.
import { CHANGE_PERIODS, type ChangePeriod, type TotalChange } from '../../history/totalChange';
import { HISTORY_KINDS, type HistoryKind } from '../../history/historySeries';
import type { Choice } from './ChoiceMenu';

/** the periods; those there is no history for yet can't be chosen */
export function periodChoices(changes: TotalChange[], shown: TotalChange | null): Choice<ChangePeriod>[] {
  return CHANGE_PERIODS.map((p) => {
    // each by what it is over: 7 days stands for 2 to 7, and is "2d" while the history is 2 days long,
    // chosen or not (one saying 7d that turns into 2d once chosen promised more than it had)
    const rung = (shown?.period === p.key ? shown : changes.find((c) => c.period === p.key))?.rung ?? p;
    return {
      key: p.key, label: rung.key, item: rung.label, title: 'Change over ' + rung.label,
      off: changes.some((c) => c.period === p.key) ? undefined : 'no history yet',
    };
  });
}

/** what the History view draws */
export const KIND_CHOICES: Choice<HistoryKind>[] = HISTORY_KINDS.map((k) => ({
  key: k.key, label: k.label, item: k.key === 'total' ? k.label : 'By ' + k.label.toLowerCase(), title: k.title,
}));
