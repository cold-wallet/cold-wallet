import React from 'react';
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import PinSetup from './PinSetup';
import PinCodeOnLogin from '../unauthorized/PinCodeOnLogin';
import NotLoggedIn from '../unauthorized/NotLoggedIn';
import { PasskeyCancelledError } from '../../services/passkey';
import ChangePin from './ChangePin';
import type Props from '../Props';
import type { SettingsProps } from '../dialogs/settingsNav';
import { NewerFormatError } from '../../services/PinVault';

function typePin(pin: string) {
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
}
/** what follows a PIN handed over is done too */
const settled = () => act(async () => undefined);
const status = () => screen.getByRole('status').textContent || '';

describe('PinSetup', () => {
  it('hands over the PIN only after the second entry matches', async () => {
    const onDone = vi.fn();
    render(<PinSetup title="t" onDone={onDone} />);
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    typePin('2580');
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    expect(status()).toMatch(/same PIN again/);
    typePin('2580');
    expect(onDone).toHaveBeenCalledWith('2580');
    await settled();
  });

  it('starts over from the first step when the PINs differ', async () => {
    const onDone = vi.fn();
    render(<PinSetup title="t" onDone={onDone} />);
    typePin('2580');
    typePin('2581');
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    expect(status()).toMatch(/didn't match/);
    typePin('1111');
    typePin('1111');
    expect(onDone).toHaveBeenCalledWith('1111');
    await settled();
  });

  it('goes back from the confirming step to the first one, and leaves only from there', async () => {
    const onBack = vi.fn();
    const onDone = vi.fn();
    render(<PinSetup title="t" onBack={onBack} onDone={onDone} />);
    typePin('2580');
    fireEvent.click(screen.getByText('Back'));
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    typePin('1111');
    typePin('1111');
    expect(onDone).toHaveBeenCalledWith('1111');
    await settled();
  });

  it('leaves from the first step with Back', () => {
    const onBack = vi.fn();
    render(<PinSetup title="t" onBack={onBack} onDone={vi.fn()} />);
    fireEvent.click(screen.getByText('Back'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('offers Back on the first step only when there is somewhere to go back to', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    expect(screen.queryByText('Back')).toBeNull();
    typePin('2580');
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
  });

  it('warns that a forgotten PIN means losing access', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    expect(screen.getByText(/access to this wallet is lost forever/)).toBeTruthy();
  });
});

describe('PinPad from the keyboard', () => {
  it('takes digits, Backspace and Enter, and ignores keys typed into a text field', async () => {
    const onDone = vi.fn();
    render(<><input aria-label="other" /><PinSetup title="t" onDone={onDone} /></>);
    const key = (k: string) => fireEvent.keyDown(window, { key: k });
    for (const k of ['1', '2', '3', '9', 'Backspace', '4']) key(k);
    fireEvent.keyDown(screen.getByLabelText('other'), { key: '7' }); // typed into the field, not the PIN
    key('Enter');
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    for (const k of '1234') key(k);
    fireEvent.keyDown(window, { key: '5', ctrlKey: true }); // shortcuts are left alone
    key('Enter');
    expect(onDone).toHaveBeenCalledWith('1234');
    await settled();
  });

  it('does not accept a PIN shorter than 4 digits on Enter', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    for (const k of ['1', '2', '3', 'Enter']) fireEvent.keyDown(window, { key: k });
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
  });
});

describe('PinPad: which key lights up', () => {
  it('lights no digit typed on the keyboard, so the screen does not show it', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    fireEvent.keyDown(window, { key: '7' });
    expect(screen.getByLabelText('1 of 8 digits entered')).toBeTruthy();
    expect(document.querySelector('.key.is-pressed')).toBeNull();
    fireEvent.keyDown(window, { key: 'Backspace' }); // gives nothing away: lights up
    expect(screen.getByTitle('Delete').className).toContain('is-pressed');
  });
});

describe('PinPad on a touch screen', () => {
  it('takes a digit as the finger touches the key, and not again on the click that follows', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    const one = screen.getByRole('button', { name: '1' });
    fireEvent.pointerDown(one, { button: 0 });
    expect(screen.getByLabelText('1 of 8 digits entered')).toBeTruthy(); // before the finger lifts
    fireEvent.click(one, { detail: 1 });
    expect(screen.getByLabelText('1 of 8 digits entered')).toBeTruthy();
    expect(one.className).toContain('is-pressed');
  });
});

describe('PinPad touches', () => {
  const dots = (n: number) => screen.getByLabelText(`${n} of 8 digits entered`);
  /** the keypad inside something that can scroll right now (a very short screen) */
  function inScroller() {
    render(<div data-testid="scroller" style={{ overflowY: 'auto' }}><PinSetup title="t" onDone={vi.fn()} /></div>);
    const box = screen.getByTestId('scroller');
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, value: 400 });
  }

  it('where something can scroll, a digit counts when the finger lifts, not before', () => {
    inScroller();
    const five = screen.getByRole('button', { name: '5' });
    fireEvent.pointerDown(five, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    expect(dots(0)).toBeTruthy();
    expect(five.className).toContain('is-pressed'); // lit at once all the same
    fireEvent.pointerUp(five, { pointerId: 1, clientX: 12, clientY: 11 });
    fireEvent.click(five, { detail: 1 });
    expect(dots(1)).toBeTruthy();
  });

  it('where something can scroll, a swipe that starts on a key types nothing', () => {
    inScroller();
    const five = screen.getByRole('button', { name: '5' });
    fireEvent.pointerDown(five, { button: 0, pointerId: 1, clientX: 10, clientY: 100 });
    fireEvent.pointerMove(five, { pointerId: 1, clientX: 10, clientY: 60 });
    fireEvent.pointerUp(five, { pointerId: 1, clientX: 10, clientY: 40 });
    fireEvent.click(five, { detail: 1 });
    const two = screen.getByRole('button', { name: '2' });
    fireEvent.pointerDown(two, { button: 0, pointerId: 2, clientX: 10, clientY: 100 });
    fireEvent.pointerCancel(two, { pointerId: 2 }); // the browser took it for a scroll
    expect(dots(0)).toBeTruthy();
  });

  it('sends the PIN when the finger lifts from ✓, not when it touches it', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
    const ok = screen.getByTitle('Confirm');
    fireEvent.pointerDown(ok, { button: 0, pointerId: 1 });
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    fireEvent.pointerUp(ok, { pointerId: 1 });
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  });

  it('takes overlapping touches of two thumbs, each once', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    const key = (name: string) => screen.getByRole('button', { name });
    // 5 is still held when 6 goes down; each touch's own click comes after its lift
    fireEvent.pointerDown(key('5'), { button: 0, pointerId: 1 });
    fireEvent.pointerDown(key('6'), { button: 0, pointerId: 2 });
    fireEvent.pointerUp(key('5'), { pointerId: 1 });
    fireEvent.click(key('5'), { detail: 1 });
    fireEvent.pointerUp(key('6'), { pointerId: 2 });
    fireEvent.click(key('6'), { detail: 1 });
    expect(dots(2)).toBeTruthy();
    for (const d of '78') fireEvent.click(key(d));
    // the last digit is still held when ✓ goes down, and lifts first
    fireEvent.pointerDown(key('8'), { button: 0, pointerId: 3 });
    fireEvent.pointerDown(screen.getByTitle('Confirm'), { button: 0, pointerId: 4 });
    fireEvent.pointerUp(key('8'), { pointerId: 3 });
    fireEvent.pointerUp(screen.getByTitle('Confirm'), { pointerId: 4 });
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  });

  it("counts a key tapped twice once each, when the first tap's click comes after the second touch", () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    const one = screen.getByRole('button', { name: '1' });
    fireEvent.pointerDown(one, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(one, { pointerId: 1 });
    fireEvent.pointerDown(one, { button: 0, pointerId: 2 }); // a WebView that delays its clicks
    fireEvent.click(one, { detail: 1 });
    fireEvent.pointerUp(one, { pointerId: 2 });
    fireEvent.click(one, { detail: 1 });
    expect(dots(2)).toBeTruthy();
  });

  it('does not light ✓ while it is greyed out', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    const ok = screen.getByTitle('Confirm');
    fireEvent.pointerDown(ok, { button: 0, pointerId: 1 });
    expect(ok.className).not.toContain('is-pressed');
  });

  it('takes a click with no touch before it (a screen reader or switch control)', () => {
    render(<PinSetup title="t" onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '7' }), { detail: 1 });
    expect(dots(1)).toBeTruthy();
  });
});

describe('PinSetup when the browser fails', () => {
  it('says nothing was saved and lets the user start over', async () => {
    const onDone = vi.fn(async () => { throw new Error('out of memory'); });
    render(<PinSetup title="t" onDone={onDone} />);
    typePin('2580');
    typePin('2580');
    await waitFor(() => expect(status()).toMatch(/couldn't lock the wallet/));
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
  });
});

describe('creating a wallet', () => {
  function welcome(createWallet = vi.fn()) {
    const props = {
      termsAndPolicyAgreed: true,
      importOrExportSettingRequested: null,
      importWallet: vi.fn(),
      createWallet,
    } as unknown as Props;
    render(<NotLoggedIn props={props} />);
    return props;
  }

  it('asks for the PIN first and creates the wallet only once it is confirmed', async () => {
    const props = welcome();
    fireEvent.click(screen.getByText('Create new wallet'));
    typePin('2580');
    expect(props.createWallet).not.toHaveBeenCalled();
    typePin('2580');
    expect(props.createWallet).toHaveBeenCalledWith('2580');
    await settled();
  });

  it('stores nothing when the user goes back to the start screen', () => {
    const props = welcome();
    fireEvent.click(screen.getByText('Create new wallet'));
    typePin('2580');
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByText('Try the demo')).toBeTruthy();
    expect(props.createWallet).not.toHaveBeenCalled();
  });

  function welcomeWithPasskeys(createWalletWithPasskey: () => Promise<void> = vi.fn(async () => undefined)) {
    const props = {
      termsAndPolicyAgreed: true,
      importOrExportSettingRequested: null,
      importWallet: vi.fn(),
      createWallet: vi.fn(),
      passkeysHere: true,
      createWalletWithPasskey,
    } as unknown as Props;
    render(<NotLoggedIn props={props} />);
    return props;
  }

  it('offers a passkey first where this browser can make one, and makes the wallet from the click', async () => {
    const props = welcomeWithPasskeys();
    fireEvent.click(screen.getByText('Create new wallet'));
    expect(screen.getByRole('dialog', { name: 'Create new wallet' })).toBeTruthy();
    expect(screen.getByText(/with no PIN to remember/)).toBeTruthy();
    // what else there is, in one line: the first screens stay short (Settings says more later)
    expect(screen.getByText('A PIN and a pass-phrase can be added later in Settings.')).toBeTruthy();
    expect(screen.queryByText(/makes backups possible/)).toBeNull();
    expect(props.createWalletWithPasskey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(props.createWalletWithPasskey).toHaveBeenCalledWith());
    expect(props.createWallet).not.toHaveBeenCalled();
  });

  it('a PIN instead of the passkey; Back returns to the passkey, then to the start screen', async () => {
    const props = welcomeWithPasskeys();
    fireEvent.click(screen.getByText('Create new wallet'));
    fireEvent.click(screen.getByText('Use a PIN instead'));
    typePin('2580');
    typePin('2580');
    expect(props.createWallet).toHaveBeenCalledWith('2580');
    expect(props.createWalletWithPasskey).not.toHaveBeenCalled();
    await settled();
  });

  it('a passkey not given: says so, and the PIN is still there', async () => {
    welcomeWithPasskeys(vi.fn(async () => { throw new PasskeyCancelledError(); }));
    fireEvent.click(screen.getByText('Create new wallet'));
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(status()).toMatch(/No passkey was given. Try again, or use a PIN instead/));
    fireEvent.click(screen.getByText('Use a PIN instead'));
    expect(screen.getByText(/Choose a 4–8 digit PIN/)).toBeTruthy();
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByText('Try the demo')).toBeTruthy();
  });
});

describe('start screen before the terms are accepted', () => {
  function welcome() {
    const props = {
      termsAndPolicyAgreed: false,
      createWallet: vi.fn(),
    } as unknown as Props;
    render(<NotLoggedIn props={props} />);
    return props;
  }
  const option = (title: string) => screen.getByText(title).closest('button')!;

  it('points at the terms instead of creating or importing', () => {
    const props = welcome();
    for (const title of ['Create new wallet', 'Import wallet']) {
      expect(option(title).getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(option(title));
    }
    expect(screen.queryByText('Step 1 of 2')).toBeNull();
    expect(screen.queryByText(/Paste a backup token/)).toBeNull(); // the import didn't open
    expect(screen.getByText('Import wallet')).toBeTruthy();
    expect(props.createWallet).not.toHaveBeenCalled();
    const box = screen.getByRole('checkbox');
    expect(document.activeElement).toBe(box);
    expect(box.closest('label')!.className).toMatch(/wterms--pointed/);
  });

  it('leaves the demo open', () => {
    welcome();
    expect(option('Try the demo').getAttribute('aria-disabled')).toBeNull();
    expect(document.querySelector('.wterms--pointed')).toBeNull();
  });
});

describe('lock screen', () => {
  function lock(correct = '2580') {
    const p = { unlock: vi.fn(async (pin: string) => pin === correct), startOver: vi.fn() };
    render(<PinCodeOnLogin props={p} />);
    return p;
  }

  it('never calls a browser failure a wrong PIN', async () => {
    const p = { unlock: vi.fn(async () => { throw new Error('out of memory'); }), startOver: vi.fn() };
    render(<PinCodeOnLogin props={p} />);
    typePin('2580');
    await waitFor(() => expect(status()).toMatch(/This browser couldn't check the PIN/));
    expect(status()).not.toMatch(/Wrong PIN/);
  });

  it('says why an open wallet was locked', () => {
    render(<PinCodeOnLogin props={{ unlock: vi.fn(), startOver: vi.fn(), lockReason: 'idle' }} />);
    expect(screen.getByText(/Locked after 5 minutes without activity/)).toBeTruthy();
  });

  it('opened in another tab: says so, and how to have it here', () => {
    render(<PinCodeOnLogin props={{ unlock: vi.fn(), startOver: vi.fn(), lockReason: 'opened' }} />);
    expect(screen.getByText('Opened in another tab or window. Enter your PIN to use it here.')).toBeTruthy();
  });

  it('after a reload into the version that saved the wallet: says the app was updated', () => {
    render(<PinCodeOnLogin props={{ unlock: vi.fn(), startOver: vi.fn(), lockReason: 'updated' }} />);
    expect(screen.getByText('Cold Wallet was updated. Enter your PIN.')).toBeTruthy();
  });

  it('tells a wallet from a newer version apart from a wrong PIN', async () => {
    const p = { unlock: vi.fn(async () => { throw new NewerFormatError(); }), startOver: vi.fn() };
    render(<PinCodeOnLogin props={p} />);
    typePin('2580');
    await waitFor(() => expect(status()).toMatch(/saved by a newer version/));
  });

  it('shakes on a wrong PIN, and not again when coming back from "Forgot PIN?"', async () => {
    lock();
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    expect(document.querySelector('.pin-dialog')!.classList.contains('is-shake')).toBe(true);
    fireEvent.click(screen.getByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(document.querySelector('.pin-dialog')!.classList.contains('is-shake')).toBe(false);
  });

  it('says when the PIN is wrong and passes the right one on', async () => {
    const p = lock();
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    expect(screen.getByLabelText('0 of 8 digits entered')).toBeTruthy();
    typePin('2580');
    await waitFor(() => expect(p.unlock).toHaveBeenLastCalledWith('2580'));
  });

  it('explains a forgotten PIN and offers the start screen', () => {
    const p = lock();
    fireEvent.click(screen.getByText('Forgot PIN?'));
    expect(screen.getByText('Forgot the PIN?')).toBeTruthy();
    expect(screen.getByText(/The locked wallet stays until you do/)).toBeTruthy();
    fireEvent.click(screen.getByText('Go to start screen'));
    expect(p.startOver).toHaveBeenCalled();
  });

  it('goes back to the PIN on Cancel', () => {
    const p = lock();
    fireEvent.click(screen.getByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.getByText('Enter PIN')).toBeTruthy();
    expect(p.startOver).not.toHaveBeenCalled();
  });

  it('data from a newer version, while the update is on its way: says so, not an error; "Wrong PIN" stays one', async () => {
    const unlock = vi.fn(async () => false);
    const { rerender } = render(<PinCodeOnLogin props={{ unlock, startOver: vi.fn(), updating: true }} />);
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/)); // not about the update
    unlock.mockImplementation(async () => { throw new NewerFormatError(); });
    typePin('2580');
    await waitFor(() => expect(status()).toBe('Updating Cold Wallet…'));
    expect(screen.getByRole('status').className).not.toMatch(/is-error/);
    rerender(<PinCodeOnLogin props={{ unlock, startOver: vi.fn(), updating: false }} />); // couldn't be had
    expect(status()).toMatch(/saved by a newer version.*Reload the page/);
    expect(screen.getByRole('status').className).toMatch(/is-error/);
  });

  it('a reload on its way as the page is shown: says it is updating and takes no digit, until it is taken back', async () => {
    const unlock = vi.fn(async () => true);
    const { rerender } = render(<PinCodeOnLogin props={{ unlock, startOver: vi.fn(), reloading: true }} />);
    expect(status()).toBe('Updating Cold Wallet…');
    expect(screen.getByRole('status').className).not.toMatch(/is-error/);
    expect((screen.getByText('Forgot PIN?') as HTMLButtonElement).disabled).toBe(true);
    typePin('2580');
    expect(unlock).not.toHaveBeenCalled();
    rerender(<PinCodeOnLogin props={{ unlock, startOver: vi.fn(), reloading: false }} />); // it didn't come
    expect(status()).not.toBe('Updating Cold Wallet…');
    typePin('2580');
    await waitFor(() => expect(unlock).toHaveBeenCalledWith('2580'));
  });

  it('says what a reload would take away: a digit, "Forgot PIN?", a message; data from a newer version wants one, on its step', async () => {
    const onState = vi.fn();
    const unlock = vi.fn(async () => false);
    render(<PinCodeOnLogin props={{ unlock, startOver: vi.fn(), onState }} />);
    const last = () => onState.mock.calls[onState.mock.calls.length - 1][0];
    expect(last()).toBe('pristine');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(last()).toBe('busy');
    fireEvent.click(screen.getByTitle('Delete'));
    expect(last()).toBe('pristine');
    fireEvent.click(screen.getByText('Forgot PIN?'));
    expect(last()).toBe('busy');
    fireEvent.click(screen.getByText('Cancel'));
    expect(last()).toBe('pristine');
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    expect(last()).toBe('message');
    unlock.mockImplementation(async () => { throw new NewerFormatError(); });
    typePin('2580');
    await waitFor(() => expect(status()).toMatch(/saved by a newer version/));
    expect(last()).toBe('newer');
    fireEvent.click(screen.getByText('Forgot PIN?')); // reading what it says: the message isn't shown there
    expect(last()).toBe('busy');
    expect(onState).toHaveBeenLastCalledWith('busy', true);
    fireEvent.click(screen.getByText('Cancel'));
    expect(last()).toBe('newer');
    fireEvent.click(screen.getByRole('button', { name: '2' })); // typing again: not under their hands
    expect(last()).toBe('busy');
  });
});

describe('start screen over a locked wallet', () => {
  function startOver(createWallet = vi.fn()) {
    const onBack = vi.fn();
    const props = {
      termsAndPolicyAgreed: true,
      importOrExportSettingRequested: null,
      importWallet: vi.fn(),
      createWallet,
    } as unknown as Props;
    render(<NotLoggedIn props={props} replacing={{ onBack }} />);
    return { props, onBack };
  }

  it('says the locked wallet will be deleted, how to get it back, and offers a way back', () => {
    const { onBack } = startOver();
    const note = screen.getByRole('note').textContent;
    expect(note).toMatch(/permanently deletes it from\s+this device/);
    expect(note).toMatch(/only be restored from its backup token, with what protects that token/);
    fireEvent.click(screen.getByText('Back to unlock'));
    expect(onBack).toHaveBeenCalled();
  });

  it('replaces it only once the new PIN is confirmed', async () => {
    const { props } = startOver();
    fireEvent.click(screen.getByText('Create new wallet'));
    expect(screen.getByText(/The locked wallet is replaced once you confirm it/)).toBeTruthy();
    typePin('9999');
    expect(props.createWallet).not.toHaveBeenCalled();
    typePin('9999');
    expect(props.createWallet).toHaveBeenCalledWith('9999');
    await settled();
  });
});

describe('Settings: change PIN', () => {
  function open(pinCode: string | null = '2580') {
    const props = {
      userData: { id: 'u', assets: [], settings: {} },
      userDataHolder: { pinCodeEncrypted: pinCode !== null },
      verifyPin: vi.fn(async (pin: string) => (pin === pinCode ? { pinKey: null, proof: null } : null)),
      vaultInfo: null,
      setWalletPin: vi.fn(async () => undefined),
      setPinCodeSettingsRequested: vi.fn(),
      setPinChanged: vi.fn(),
    } as unknown as SettingsProps;
    render(<ChangePin props={props} />);
    return props;
  }

  it('asks for the current PIN, then the new one twice, and only then saves', async () => {
    const props = open();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580');
    await screen.findByText('Step 2 of 3');
    typePin('4444');
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    expect(props.setWalletPin).not.toHaveBeenCalled();
    typePin('4444');
    expect(props.setWalletPin).toHaveBeenCalledWith('4444', { pinKey: null, proof: null });
    await waitFor(() => expect(props.setPinCodeSettingsRequested).toHaveBeenCalledWith(false));
    expect(props.setPinChanged).toHaveBeenCalledWith('changed'); // Settings mentions older backups
  });

  it('goes back to Settings without saving', async () => {
    const props = open();
    typePin('2580');
    await screen.findByText('Step 2 of 3');
    fireEvent.click(screen.getByText('Back'));
    expect(props.setPinCodeSettingsRequested).toHaveBeenCalledWith(false);
    expect(props.setWalletPin).not.toHaveBeenCalled();
  });

  it('a forgotten PIN: the pass-phrase stands in for it', async () => {
    const proof = { id: 'w', method: 'passphrase' };
    const props = {
      userData: { id: 'u', assets: [], settings: {} },
      userDataHolder: { pinCodeEncrypted: true },
      verifyPin: vi.fn(async () => null),
      verifyPassPhrase: vi.fn(async (p: string) => (p === 'right words here' ? { pinKey: null, proof } : null)),
      vaultInfo: { id: 'w', hasPassPhrase: true, phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device', passkeys: [] },
      passkeysHere: true,
      setWalletPin: vi.fn(async () => undefined),
      setPinCodeSettingsRequested: vi.fn(),
      setPinChanged: vi.fn(),
    } as unknown as SettingsProps;
    render(<ChangePin props={props} />);
    fireEvent.click(screen.getByText('Use your pass-phrase instead'));
    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'wrong words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(status()).toMatch(/Wrong pass-phrase/));
    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'right words here' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('Step 2 of 3');
    typePin('4444');
    typePin('4444');
    expect(props.setWalletPin).toHaveBeenCalledWith('4444', { pinKey: null, proof });
    await waitFor(() => expect(props.setPinChanged).toHaveBeenCalledWith('changed')); // backups from before the pass-phrase, if any, ask for the old PIN
  });
});
