// The form of an address, as Settings and Add asset show it: where the keyboard goes as it opens, and what it keeps
// from the browser. (What is saved, and what is said of a mistake: AddressesSettings.test.tsx, EditDialog.test.tsx.)
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AddressForm from './AddressForm';
import { putCamera } from '../../utils/cameraTestKit';
import { startOver } from '../../utils/backTestKit';

const EVM = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';

type Over = Partial<React.ComponentProps<typeof AddressForm>>;
function show(over: Over = {}) {
  const onSave = vi.fn(), onCancel = vi.fn();
  const view = render(<AddressForm tracked={[]} onSave={onSave} onCancel={onCancel} {...over} />);
  return { onSave, onCancel, ...view };
}
const address = () => screen.getByLabelText('Address') as HTMLInputElement;
const name = () => screen.getByLabelText(/^Name/) as HTMLInputElement;

describe('the form', () => {
  it('opens with the keyboard in the address; in the name, where the address is there already or stays', () => {
    show().unmount();
    const { unmount } = show();
    expect(document.activeElement).toBe(address());
    unmount();
    const pasted = show({ initial: EVM });
    expect(address().value).toBe(EVM);
    expect(document.activeElement).toBe(name());
    pasted.unmount();
    show({ renaming: { network: 'evm', address: EVM.toLowerCase(), addedAt: 0, name: 'Main' } });
    expect(screen.queryByLabelText('Address')).toBeNull();
    expect(document.activeElement).toBe(name());
  });

  it('is sent by Enter, and left by Cancel', () => {
    const { onSave, onCancel } = show();
    fireEvent.change(address(), { target: { value: EVM } });
    fireEvent.submit(address().closest('form') as HTMLFormElement);
    expect(onSave.mock.calls).toEqual([[EVM.toLowerCase(), null]]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('says what is wrong with an address once the field is left, not while it is typed in; of one that came with it, at once', () => {
    const { unmount } = show();
    const said = () => !!screen.queryByText(/^Not a whole address/);
    fireEvent.change(address(), { target: { value: '0xC02a' } });
    expect(said()).toBe(false);
    fireEvent.blur(address());
    expect(said()).toBe(true);
    fireEvent.change(address(), { target: { value: '0xC02aa' } });
    expect(said()).toBe(false);
    unmount();
    show({ initial: '0xC02a' });
    expect(said()).toBe(true);
  });

  it('keeps the address from the browser\'s spellcheck and suggestions', () => {
    show();
    expect([address().getAttribute('spellcheck'), address().autocomplete, address().getAttribute('autocorrect')]).toEqual(['false', 'off', 'off']);
  });
});

describe('taking the address', () => {
  afterEach(async () => { await startOver(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const touch = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('coarse') }));
  /** what is copied; none: the browser doesn't give it */
  const copied = (text?: string) => Object.assign(navigator, { clipboard: { readText: vi.fn(async () => { if (text === undefined) throw new Error('no'); return text; }) } });
  const button = (called: string) => screen.queryByRole('button', { name: called });
  const scan = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Scan QR' })); await screen.findByText('Scan QR', { selector: '.cfg-title b' }); };

  it('with neither a camera nor a finger, is only pasted into the field', async () => {
    putCamera({ cameras: 0 });
    show();
    await act(async () => { await Promise.resolve(); });
    expect([button('Scan QR'), button('Paste')]).toEqual([null, null]);
    expect(screen.getByText('In your wallet’s app open Receive, copy the address and paste it here.')).toBeTruthy();
  });

  it('a laptop reads it off a QR: it comes to the form to be looked at, the name typed before kept, and is added only then', async () => {
    const camera = putCamera();
    copied(EVM); // (a laptop pastes with its keyboard)
    const { onSave } = show({ head: <h4>Add a wallet</h4> });
    fireEvent.change(name(), { target: { value: 'Phone' } });
    await screen.findByRole('button', { name: 'Scan QR' });
    expect(button('Paste')).toBeNull();
    await scan();
    expect(screen.queryByText('Add a wallet')).toBeNull(); // (the camera has a head of its own)
    camera.shows(`ethereum:${EVM}@1`);
    await waitFor(() => expect(screen.queryByLabelText('Address')).toBeTruthy());
    expect(camera.on()).toBe(0);
    expect([address().value, name().value]).toEqual([EVM.toLowerCase(), 'Phone']);
    expect(screen.getByText(/^EVM address/)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add wallet' }));
    expect(onSave.mock.calls).toEqual([[EVM.toLowerCase(), 'Phone']]);
  });

  it('a QR that is no address is said so, and the camera looks on', async () => {
    const camera = putCamera();
    show();
    await scan();
    camera.shows('https://example.com/app');
    expect(await screen.findByText(/^This QR isn’t an address/)).toBeTruthy();
    camera.shows(`ethereum:${EVM}@1/transfer?address=${EVM}&uint256=1`);
    expect(await screen.findByText(/^This QR asks for a payment/)).toBeTruthy();
    expect(camera.on()).toBe(1);
    camera.shows(EVM);
    await waitFor(() => expect(screen.queryByLabelText('Address')).toBeTruthy());
  });

  it('Back, or Escape, goes from the camera to the form', async () => {
    const camera = putCamera();
    const { onCancel } = show();
    for (const leave of [() => fireEvent.click(screen.getByRole('button', { name: 'Back' })), () => fireEvent.keyDown(window, { key: 'Escape' })]) {
      await scan();
      await waitFor(() => expect(camera.on()).toBe(1));
      leave();
      expect(address().value).toBe('');
      expect(camera.on()).toBe(0);
    }
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('a camera that isn\'t allowed says why, and leads to pasting', async () => {
    putCamera({ refusals: ['NotAllowedError'] });
    copied(EVM);
    show();
    await scan();
    expect((await screen.findByRole('alert')).textContent).toContain('The camera isn’t allowed for this site');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Paste the address' })); });
    expect(address().value).toBe(EVM);
  });

  it('a phone pastes it with a tap; where the browser doesn\'t give what was copied, it says so and the field is ready', async () => {
    putCamera({ cameras: 0 });
    touch(true);
    copied(`  ${EVM}\n`);
    const { unmount } = show();
    expect(screen.getByText(/then tap Paste\.$/)).toBeTruthy();
    await act(async () => { fireEvent.click(button('Paste') as HTMLElement); });
    expect(address().value).toBe(EVM);
    expect(screen.getByText(/^EVM address/)).toBeTruthy();
    unmount();
    copied();
    show();
    address().blur();
    await act(async () => { fireEvent.click(button('Paste') as HTMLElement); });
    expect(screen.getByText('The browser didn’t give what was copied: paste it into the field.')).toBeTruthy();
    expect(document.activeElement).toBe(address());
  });

  it('isn\'t offered where only the name is changed', async () => {
    putCamera();
    show({ renaming: { network: 'evm', address: EVM.toLowerCase(), addedAt: 0 } });
    await act(async () => { await Promise.resolve(); });
    expect(button('Scan QR')).toBeNull();
  });
});
