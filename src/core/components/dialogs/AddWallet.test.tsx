// A wallet added by its address, from each place that offers it: Settings, Add asset. (The form itself:
// AddressForm.test.tsx; the list of addresses: AddressesSettings.test.tsx.)
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type Props from '../Props';
import SettingsDialog from './SettingsDialog';
import EditDialog from './EditDialog';
import UserData, { UserSettings } from '../../domain/UserData';
import { back, settled, startOver } from '../../utils/backTestKit';
import { idleStore } from '../../refresh/refreshTestKit';

const EVM = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const A = '0x00000000000000000000000000000000000000a1';

function propsFor(addresses: string[] = [], over: Record<string, unknown> = {}) {
  const settings = Object.assign(new UserSettings(), { addresses: addresses.map((address) => ({ network: 'evm', address, addedAt: 0 })) });
  const base: Record<string, unknown> = {
    demoPage: false, isDemoMode: false, allAssets: [],
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'x' },
    userData: new UserData('w', settings, []),
    browserWallets: [], walletsSearched: true,
    integrationSwitches: { connecting: () => false, refused: () => null, turn: vi.fn(), forgetRefusal: vi.fn() },
    refresh: { store: idleStore },
    saveAddress: vi.fn(), changeUserData: vi.fn(), currencyOptions: () => [],
    ...over,
  };
  return new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|load|toggle|revert|handle)/.test(k) ? vi.fn() : undefined),
  }) as unknown as Props;
}
const settings = (addresses: string[] = [], over: Record<string, unknown> = {}) => {
  const props = propsFor(addresses, over), onClose = vi.fn();
  return { props, onClose, ...render(<SettingsDialog props={props} onClose={onClose} />) };
};
const row = (view: string) => document.querySelector(`[data-view="${view}"]`) as HTMLElement;
const title = () => document.querySelector('.cfg-title')?.textContent;
const address = () => screen.queryByLabelText('Address') as HTMLInputElement | null;

afterEach(startOver);

describe('the addresses in Settings', () => {
  it('are one row: how many, and how far the search of their tokens is', () => {
    settings([A, EVM.toLowerCase()], { refresh: { store: idleStore, metaMaskScan: { done: 1, total: 8 } } });
    const said = row('addresses').closest('.intg')?.querySelector('.intg__status')?.textContent;
    expect(said).toBe('2 addresses · searching tokens 12%');
  });

  it('one added from their list is on it, and Back goes on to Settings', () => {
    const { props } = settings([A]);
    fireEvent.click(row('addresses'));
    fireEvent.click(document.querySelector('[data-add]') as HTMLElement);
    fireEvent.change(address() as HTMLInputElement, { target: { value: EVM } });
    fireEvent.submit(address()?.closest('form') as HTMLFormElement);
    expect(props.saveAddress).toHaveBeenCalledWith(EVM.toLowerCase(), null);
    expect(title()).toBe('Addresses');
    fireEvent.click(document.querySelector('.backbtn') as HTMLElement);
    expect(title()).toBeUndefined();
    expect(document.activeElement).toBe(row('addresses'));
  });
});

describe('Add asset', () => {
  it('Back leaves the address for the currencies, then closes the window', async () => {
    const onClose = vi.fn();
    render(<EditDialog props={propsFor()} editing={null} onClose={onClose} onSettings={vi.fn()} />);
    await settled();
    fireEvent.click(document.querySelector('.connect-cta') as HTMLElement);
    await settled();
    expect(address()).toBeTruthy();
    await back();
    expect(address()).toBeNull();
    expect(screen.getByPlaceholderText(/Search all currencies/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
