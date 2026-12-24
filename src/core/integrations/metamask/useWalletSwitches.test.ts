import { act, renderHook } from '@testing-library/react';
import { METAMASK_WALLET, type BrowserWallet } from '../../domain/AssetDTO';
import useWalletSwitches, { type WalletAnswer } from './useWalletSwitches';

const A = '0x00000000000000000000000000000000000000a1';

/** MetaMask's switch in a wallet, and each request's answer in the test's hands */
function setup({ accounts = [] as string[], sample = false } = {}) {
  const answers: ((a: WalletAnswer) => void)[] = [];
  const connect = vi.fn(() => new Promise<WalletAnswer>((r) => { answers.push(r); }));
  const save = vi.fn();
  let now = { walletId: 'w', accounts, save };
  const { result, rerender } = renderHook((p: typeof now) => useWalletSwitches({
    walletId: p.walletId, accounts: { metamask: p.accounts }, connect, sample,
    save: (wallet, on) => { expect(wallet).toBe(METAMASK_WALLET); p.save(on); },
  })(METAMASK_WALLET), { initialProps: now });
  return {
    connect, save,
    said: () => ({ asking: result.current.asking, refused: result.current.refused }),
    turn: (on: boolean) => act(async () => result.current.turn(on)),
    answer: (n: number, a: WalletAnswer) => act(async () => answers[n](a)),
    give: (...given: string[]) => { now = { ...now, accounts: given }; rerender(now); },
    now: (over: Partial<typeof now>) => { now = { ...now, ...over }; rerender(now); },
    seen: () => act(() => result.current.forgetRefusal()),
  };
}
const idle = { asking: false, refused: false }, asking = { asking: true, refused: false }, refused = { asking: false, refused: true };

describe('MetaMask switched on', () => {
  it('is on once it gives its accounts, saved over the wallet as it is by then', async () => {
    const t = setup();
    await t.turn(true);
    expect(t.said()).toEqual(asking);
    const later = vi.fn();
    t.now({ save: later }); // (the wallet changed meanwhile)
    await t.answer(0, 'given');
    t.give(A);
    expect(t.said()).toEqual(idle);
    expect(t.save).not.toHaveBeenCalled();
    expect(later.mock.calls).toEqual([[true]]);
  });

  it('is on at once when it gives them already', async () => {
    const t = setup({ accounts: [A] });
    await t.turn(true);
    expect(t.connect).not.toHaveBeenCalled();
    expect(t.save.mock.calls).toEqual([[true]]);
    expect(t.said()).toEqual(idle);
  });

  it('turned down, stays off and says so, until asked again, seen, or allowed after all', async () => {
    const t = setup();
    await t.turn(true);
    await t.answer(0, 'refused');
    expect(t.said()).toEqual(refused);
    await t.turn(true);
    expect(t.said()).toEqual(asking);
    await t.answer(1, 'refused');
    t.seen();
    expect(t.said()).toEqual(idle);
    await t.turn(true);
    await t.answer(2, 'refused');
    t.give(A);
    expect(t.said()).toEqual(idle);
    expect(t.save).not.toHaveBeenCalled();
  });

  it('asking since before (the page was reloaded meanwhile), isn\'t taken for turned down: waits for its accounts', async () => {
    const t = setup();
    await t.turn(true);
    await t.answer(0, 'asking');
    expect(t.said()).toEqual(asking);
    t.give(A);
    expect(t.said()).toEqual(idle);
    expect(t.save.mock.calls).toEqual([[true]]);
  });

  it('called off, stays off, whatever is answered later; nothing is saved', async () => {
    for (const how of ['given', 'refused'] as const) {
      const t = setup();
      await t.turn(true);
      await t.turn(false);
      expect(t.said()).toEqual(idle);
      await t.answer(0, how);
      if (how === 'given') t.give(A);
      expect(t.said()).toEqual(idle);
      expect(t.save).not.toHaveBeenCalled();
    }
  });

  it('called off and switched on again while it still asks: what is answered to the first request counts', async () => {
    const t = setup();
    await t.turn(true);
    await t.turn(false);
    await t.turn(true);
    await t.answer(1, 'asking');
    expect(t.said()).toEqual(asking);
    await t.answer(0, 'refused');
    expect(t.said()).toEqual(refused);
  });

  it('an earlier request turned down says nothing of a later one still open (a wallet that asks twice)', async () => {
    const t = setup();
    await t.turn(true);
    await t.turn(false);
    await t.turn(true);
    await t.answer(0, 'refused');
    expect(t.said()).toEqual(asking);
    await t.answer(1, 'refused');
    expect(t.said()).toEqual(refused);
  });

  it('isn\'t on when its accounts come with the wallet locked or another one open, nor once it is open again', async () => {
    const t = setup();
    await t.turn(true);
    t.now({ walletId: 'other' });
    expect(t.said()).toEqual(idle);
    t.give(A);
    t.now({ walletId: 'w' });
    expect(t.said()).toEqual(idle);
    expect(t.save).not.toHaveBeenCalled();
  });
});

it('switched off, MetaMask is off at once', async () => {
  const t = setup({ accounts: [A] });
  await t.turn(false);
  expect(t.save.mock.calls).toEqual([[false]]);
});

it('the demo\'s is only switched: nothing is asked', async () => {
  const t = setup({ sample: true });
  await t.turn(true);
  await t.turn(false);
  expect(t.connect).not.toHaveBeenCalled();
  expect(t.save.mock.calls).toEqual([[true], [false]]);
  expect(t.said()).toEqual(idle);
});

describe('two wallets in the browser', () => {
  const RABBY: BrowserWallet = { key: 'wallet:io.rabby', name: 'Rabby' };
  /** both switches in one wallet, each request's answer in the test's hands */
  function both() {
    const answers: Record<string, (a: WalletAnswer) => void> = {};
    const save = vi.fn();
    const connect = (key: string) => new Promise<WalletAnswer>((r) => { answers[key] = r; });
    let accounts: Record<string, string[]> = {};
    const { result, rerender } = renderHook(() => useWalletSwitches({ walletId: 'w', accounts, connect, save }));
    const said = (w: BrowserWallet) => { const { asking: a, refused: r } = result.current(w); return { asking: a, refused: r }; };
    return {
      save, said,
      turn: (w: BrowserWallet, on: boolean) => act(async () => result.current(w).turn(on)),
      answer: (w: BrowserWallet, a: WalletAnswer) => act(async () => answers[w.key](a)),
      give: (now: Record<string, string[]>) => { accounts = now; rerender(); },
      seen: (w: BrowserWallet) => act(() => result.current(w).forgetRefusal()),
    };
  }

  it('are waited for each on its own: what one gives doesn\'t switch the other on', async () => {
    const t = both();
    await t.turn(METAMASK_WALLET, true);
    await t.turn(RABBY, true);
    t.give({ [RABBY.key]: [A] });
    expect(t.save.mock.calls).toEqual([[RABBY, true]]);
    expect([t.said(METAMASK_WALLET), t.said(RABBY)]).toEqual([asking, idle]);
    t.give({ [RABBY.key]: [A], metamask: [A] });
    expect(t.save.mock.calls).toEqual([[RABBY, true], [METAMASK_WALLET, true]]);
  });

  it('one turned down says so of itself alone, and is seen on its own', async () => {
    const t = both();
    await t.turn(METAMASK_WALLET, true);
    await t.turn(RABBY, true);
    await t.answer(RABBY, 'refused');
    expect([t.said(METAMASK_WALLET), t.said(RABBY)]).toEqual([asking, refused]);
    await t.answer(METAMASK_WALLET, 'refused');
    t.seen(RABBY);
    expect([t.said(METAMASK_WALLET), t.said(RABBY)]).toEqual([refused, idle]);
  });

  it('one switched off leaves the other on', async () => {
    const t = both();
    t.give({ [RABBY.key]: [A], metamask: [A] });
    await t.turn(RABBY, false);
    expect(t.save.mock.calls).toEqual([[RABBY, false]]);
  });
});
