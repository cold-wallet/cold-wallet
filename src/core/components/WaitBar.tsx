// components/WaitBar.tsx — a thin bar that runs while something is waited for, for as long as it takes: how far it is
// isn't known (a search with a known size has ScanLine). In place of the browser's own <progress>, which each browser
// draws in colors of its own.
import React from "react";

/** @param label what is waited for: read out by a screen reader */
export default function WaitBar({ label }: { label: string }) {
  return <div className="waitbar" role="progressbar" aria-label={label}><i /></div>;
}
