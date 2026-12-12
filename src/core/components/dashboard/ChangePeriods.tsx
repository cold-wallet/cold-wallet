// components/dashboard/ChangePeriods.tsx — the period of Allocation's change view (24h, 7d…), on the
// dashboard and in the expanded view: one button saying it, opening the periods as a menu (ChoiceMenu).
// Those there is no history for yet can't be chosen; each says what it is over where the history is
// shorter ("3d" for 7 days), as the change of the total does (periodChoices).
import React from 'react';
import type { ChangePeriod, TotalChange } from '../../history/totalChange';
import ChoiceMenu from './ChoiceMenu';
import { periodChoices } from './viewChoices';

export default function ChangePeriods({ changes, shown, onChoose }: {
  /** the change of the total over each period there is history for (totalChanges) */
  changes: TotalChange[];
  /** the one shown (shownChange) */
  shown: TotalChange | null;
  onChoose: (period: ChangePeriod) => void;
}) {
  return <ChoiceMenu choices={periodChoices(changes, shown)} chosen={shown?.period ?? '24h'} onChoose={onChoose}
                     name="Heatmap over" hint="choose the period" />;
}
