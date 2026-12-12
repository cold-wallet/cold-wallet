// components/dashboard/HistoryKinds.tsx — what the History view draws (Total, by type, by currency, each
// holding): one button saying it, opening the choices as a menu (ChoiceMenu), where the change view has its
// period.
import React from 'react';
import type { HistoryKind } from '../../history/historySeries';
import ChoiceMenu from './ChoiceMenu';
import { KIND_CHOICES } from './viewChoices';

export default function HistoryKinds({ kind, onChoose }: { kind: HistoryKind; onChoose: (kind: HistoryKind) => void }) {
  return <ChoiceMenu choices={KIND_CHOICES} chosen={kind} onChoose={onChoose} name="History of" hint="choose what the history shows" />;
}
