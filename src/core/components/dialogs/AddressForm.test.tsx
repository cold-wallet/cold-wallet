// The form of an address, as Settings and Add asset show it: where the keyboard goes as it opens, and what it keeps
// from the browser. (What is saved, and what is said of a mistake: AddressesSettings.test.tsx, EditDialog.test.tsx.)
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AddressForm from './AddressForm';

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
