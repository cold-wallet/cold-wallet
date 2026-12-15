// Asks before a point of the history is deleted (from the History view's tip, see HistoryChart): when it was
// and the total then, that every holding in it goes with it, from this device, and that it can't come back.
// Back closes it, as Cancel does, and so does Escape. It may be over the expanded view: its keys are its own
// (Escape closes it, not the view under it; Tab goes round its own buttons, not those under it).
import React, { useEffect, useRef, useState } from 'react';
import useBackCloses from '../../utils/useBackCloses';
import { NewerHistoryError } from '../../history/balanceHistory';

interface ConfirmPointDeleteProps {
  /** when the point was, as the tip says it ("Dec 7, 09:15") */
  when: string;
  /** the total then, as the tip says it; empty while amounts are hidden */
  total: string;
  /** deletes it; rejects where it couldn't be */
  onDelete: () => Promise<void>;
  onClose: () => void;
}

export default function ConfirmPointDelete({ when, total, onDelete, onClose }: ConfirmPointDeleteProps) {
  const [busy, setBusy] = useState(false);
  /** why it couldn't be deleted: 'newer' (saved by a newer version: trying again won't do), or any other */
  const [failed, setFailed] = useState<'newer' | 'other' | null>(null);
  // (not while it is being deleted: it would look undone)
  // (Escape too; Tab goes round its own buttons, even while both are off as it is deleted, not those under it)
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(onClose, busy, box);
  // (focus to Cancel)
  useEffect(() => { box.current?.querySelector<HTMLElement>('.btn')?.focus(); }, []);
  function confirm() {
    setBusy(true);
    setFailed(null);
    onDelete().then(onClose, (e: unknown) => {
      setBusy(false);
      setFailed(e instanceof NewerHistoryError ? 'newer' : 'other');
    });
  }
  return (
    // (scrim--point: the chart keeps its point chosen as this is pressed, see HistoryChart)
    <div className="scrim scrim--point" onClick={busy ? undefined : onClose}>
      <div ref={box} tabIndex={-1} className="dialog confirm" style={{ width: 380 }} onClick={(e) => e.stopPropagation()} role="dialog"
           aria-modal="true" aria-labelledby="point-delete-title">
        <div className="confirm__ico">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
        </div>
        <h3 id="point-delete-title">Delete this point?</h3>
        <p className="confirm__text">
          <b style={{ color: 'var(--ink)' }}>{when}</b>{total && <> · total <b className="num" style={{ color: 'var(--ink)' }}>{total}</b></>}.
          {" It goes from the history on this device, with every holding in it, and from the changes counted from it. This can't be undone."}
        </p>
        {failed && (
          <p className="confirm__text" style={{ color: 'var(--danger)' }}>
            {failed === 'newer' ? "It couldn't be deleted: a newer version of the app saved this part of the history." : "It couldn't be deleted. Try again."}
          </p>
        )}
        <div className="dialog__actions">
          <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn--danger" onClick={confirm} disabled={busy}>Delete</button>
        </div>
      </div>
    </div>
  );
}
