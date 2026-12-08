import { COINGECKO_FAILURE_PAUSE_MS, COINGECKO_GAP_MS, coinGeckoFailed, coinGeckoPausedFor, coinGeckoSent, coinGeckoTurn } from './gate';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** when the turn came, in ms from now, and whether the request may go */
async function turnAfter(): Promise<{ at: number, go: boolean }> {
  const start = Date.now();
  let go: boolean | undefined;
  void coinGeckoTurn().then((g) => { go = g; });
  await vi.advanceTimersByTimeAsync(0);
  while (go === undefined) await vi.advanceTimersByTimeAsync(100);
  return { at: Date.now() - start, go };
}

describe('the requests to CoinGecko', () => {
  it('go at once while none went lately', async () => {
    expect(await turnAfter()).toEqual({ at: 0, go: true });
  });

  it('that can wait go a second after any other, one at a time', async () => {
    coinGeckoSent();
    const first = turnAfter();
    expect((await first).at).toBe(COINGECKO_GAP_MS);
    // (the one that went counts too)
    expect((await turnAfter()).at).toBe(COINGECKO_GAP_MS);
  });

  it('don\'t go for a minute after any one failed, and aren\'t a failure of their own', async () => {
    coinGeckoFailed();
    expect(coinGeckoPausedFor()).toBe(COINGECKO_FAILURE_PAUSE_MS);
    expect(await turnAfter()).toEqual({ at: 0, go: false });
    expect(coinGeckoPausedFor()).toBe(COINGECKO_FAILURE_PAUSE_MS);
    await vi.advanceTimersByTimeAsync(COINGECKO_FAILURE_PAUSE_MS);
    expect(coinGeckoPausedFor()).toBe(0);
    expect((await turnAfter()).go).toBe(true);
  });

  it('waiting for their turn don\'t go if a failure came meanwhile', async () => {
    coinGeckoSent();
    let go: boolean | undefined;
    void coinGeckoTurn().then((g) => { go = g; });
    await vi.advanceTimersByTimeAsync(500);
    coinGeckoFailed();
    await vi.advanceTimersByTimeAsync(COINGECKO_GAP_MS);
    expect(go).toBe(false);
  });

  it('wait no longer than a pause and a gap after the clock was put back', async () => {
    coinGeckoSent(Date.now() + 24 * 60 * 60_000);
    expect((await turnAfter()).at).toBe(COINGECKO_GAP_MS);
    coinGeckoFailed(Date.now() + 24 * 60 * 60_000);
    expect(coinGeckoPausedFor()).toBe(COINGECKO_FAILURE_PAUSE_MS);
  });
});
