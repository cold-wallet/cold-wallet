// components/dashboard/ChartWait.tsx — in a view's chart place while the history is too young for it: what it
// waits for, and how long, counted again as time goes by (see viewWait).
import React, { useState } from 'react';
import useInterval from '../../utils/useInterval';

const TICK = 15_000;

export default function ChartWait({ lines, label }: { lines: (now: number) => string[]; label: string }) {
  // (counted at each render, a point just saved too; and again every few seconds)
  const [, tick] = useState(0);
  useInterval(() => tick((n) => n + 1), TICK);
  return (
    <div className="chart-pending chart-wait" role="status" aria-label={label}>
      {lines(Date.now()).map((l) => <p key={l}>{l}</p>)}
    </div>
  );
}
