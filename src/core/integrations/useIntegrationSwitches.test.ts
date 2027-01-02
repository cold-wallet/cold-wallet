import { act, renderHook } from '@testing-library/react';
import UserData, { UserSettings } from '../domain/UserData';
import type { ConnectAnswer } from './connecting';
import { CONNECT_TIMEOUT_MS } from './connecting';
import useIntegrationSwitches from './useIntegrationSwitches';
import { withSwitch } from './integrationKeys';
import { expectLogs } from '../../testLogs';

expectLogs(/^could not connect kraken: /);

const exchange = (key: string) => ({ enabled: false, apiKey: key, apiSecret: 's', password: null, additionalSetting: null });
const walletOf = (id: string | null, key = 'k') =>
  new UserData(id, Object.assign(new UserSettings(), { integrations: { kraken: exchange(key), bybit: exchange(key) } }));

/** the switches over a wallet, each request held back until the test answers it */
function open(sample = false) {
  const asked: { name: string; key?: string; answer: (a: ConnectAnswer) => void; fail: (e: unknown) => void }[] = [];
  let wallet = walletOf('w');
  const view = renderHook(() => useIntegrationSwitches({
    walletId: wallet.id, settings: wallet.settings, sample,
    connect: (name, keys) => new Promise((answer, fail) => asked.push({ name, key: keys.key, answer, fail })),
    save: (name, on) => { wallet = withSwitch(wallet, name, on); },
  }));
  return {
    asked,
    switches: () => view.result.current,
    turn: (name: string, on: boolean) => act(() => view.result.current.turn(name, on)),
    answer: (i: number, a: ConnectAnswer) => act(async () => asked[i].answer(a)),
    replace: (next: UserData) => { wallet = next; view.rerender(); },
    on: () => Object.entries(wallet.settings.integrations).filter(([, i]) => i.enabled).map(([n]) => n),
    state: (name: string) => [view.result.current.connecting(name), view.result.current.refused(name)],
    view,
  };
}
const ok = () => ({ take: vi.fn() });

describe('the switches of the integrations', () => {
  it('on only once it answers, with its balances taken first', async () => {
    const t = open();
    t.turn('kraken', true);
    expect([t.state('kraken'), t.on()]).toEqual([[true, null], []]);
    const answer = ok();
    await t.answer(0, answer);
    expect(answer.take).toHaveBeenCalledTimes(1);
    expect([t.state('kraken'), t.on()]).toEqual([[false, null], ['kraken']]);
  });

  it('turned down, it stays off and says why, until it is tried again', async () => {
    const t = open();
    t.turn('kraken', true);
    await t.answer(0, { refused: 'rejected' });
    expect([t.state('kraken'), t.on()]).toEqual([[false, 'rejected'], []]);
    t.turn('kraken', true);
    expect(t.state('kraken')).toEqual([true, null]);
    expect(t.asked).toHaveLength(2);
    await act(async () => t.asked[1].fail(new Error('boom')));
    expect(t.state('kraken')).toEqual([false, 'failed']);
    act(() => t.switches().forgetRefusal('bybit'));
    expect(t.state('kraken')).toEqual([false, 'failed']);
    act(() => t.switches().forgetRefusal());
    expect(t.state('kraken')).toEqual([false, null]);
  });

  it('each goes its own way', async () => {
    const t = open();
    t.turn('kraken', true);
    t.turn('bybit', true);
    await t.answer(1, ok());
    expect([t.state('kraken'), t.state('bybit'), t.on()]).toEqual([[true, null], [false, null], ['bybit']]);
    act(() => t.switches().forgetRefusal()); // (Settings closed: it goes on connecting)
    await t.answer(0, ok());
    expect(t.on()).toEqual(['kraken', 'bybit']);
  });

  it('called off, an answer that comes later changes nothing', async () => {
    const t = open();
    t.turn('kraken', true);
    t.turn('kraken', false);
    expect(t.state('kraken')).toEqual([false, null]);
    const late = ok();
    await t.answer(0, late);
    expect([late.take.mock.calls.length, t.state('kraken'), t.on()]).toEqual([0, [false, null], []]);
  });

  it('pressed again after it was called off, it waits for the same request', async () => {
    const t = open();
    t.turn('kraken', true);
    t.turn('kraken', false);
    t.turn('kraken', true);
    expect(t.asked).toHaveLength(1);
    const answer = ok();
    await t.answer(0, answer);
    expect([answer.take.mock.calls.length, t.on()]).toEqual([1, ['kraken']]);
    t.turn('kraken', false);
    expect(t.on()).toEqual([]);
  });

  it('with other keys it asks anew, and the answer to those it had is dropped', async () => {
    const t = open();
    t.turn('kraken', true);
    t.turn('kraken', false);
    t.replace(walletOf('w', 'k2'));
    t.turn('kraken', true);
    expect(t.asked.map((a) => a.key)).toEqual(['k', 'k2']);
    const old = ok();
    await t.answer(0, old);
    expect([old.take.mock.calls.length, t.state('kraken')]).toEqual([0, [true, null]]);
    await t.answer(1, ok());
    expect(t.on()).toEqual(['kraken']);
  });

  it('other keys brought by a backup of the same wallet meanwhile: it is not switched on', async () => {
    const t = open();
    t.turn('kraken', true);
    t.replace(walletOf('w', 'restored'));
    const answer = ok();
    await t.answer(0, answer);
    expect([answer.take.mock.calls.length, t.state('kraken'), t.on()]).toEqual([0, [false, null], []]);
  });

  it('locked and unlocked meanwhile, or with another wallet open, it is off', async () => {
    const t = open();
    t.turn('kraken', true);
    t.replace(walletOf(null));
    t.replace(walletOf('w'));
    expect(t.state('kraken')).toEqual([false, null]);
    const answer = ok();
    await t.answer(0, answer);
    expect([answer.take.mock.calls.length, t.on()]).toEqual([0, []]);
    t.turn('kraken', true);
    t.replace(walletOf('another'));
    await t.answer(1, answer);
    expect([answer.take.mock.calls.length, t.on()]).toEqual([0, []]);
  });

  it('is not waited for for ever', async () => {
    vi.useFakeTimers();
    try {
      const t = open();
      t.turn('kraken', true);
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS); });
      expect(t.state('kraken')).toEqual([false, 'no-answer']);
      const late = ok();
      await t.answer(0, late);
      expect([late.take.mock.calls.length, t.on()]).toEqual([0, []]);
      t.turn('kraken', true);
      expect(t.asked).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the demo's are samples: they go on and off at once", () => {
    const t = open(true);
    t.turn('kraken', true);
    expect([t.on(), t.asked]).toEqual([['kraken'], []]);
    t.turn('kraken', false);
    expect(t.on()).toEqual([]);
  });
});
