// utils/backTestKit.ts — for tests of Back (useBackCloses): the browser's history moves after a while, and
// what one test leaves open or under way must not reach the next.
import { act, cleanup } from '@testing-library/react';
import { forgetAllForTests } from './useBackCloses';

/** how many of this page's entries are above the one the page had (0: none of ours) */
export const depth = () => (window.history.state?.coldWalletLayer?.depth as number | undefined) ?? 0;
/** what moves through the history has moved, and what that opens or closes is shown */
export const settled = () => act(() => new Promise((r) => setTimeout(r, 30)));
/** (twice: what Back closes is shown only once its act ends, and a move that follows from that comes then) */
export const back = async () => { await act(async () => { window.history.back(); }); await settled(); await settled(); };
export const forward = async () => { await act(async () => { window.history.forward(); }); await settled(); await settled(); };

/** (afterEach) nothing open and back on the page's own entry */
export async function startOver() {
  cleanup();
  await settled();
  forgetAllForTests();
  for (let i = 0; i < 10 && depth() > 0; i++) await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 30)); });
  forgetAllForTests();
}
