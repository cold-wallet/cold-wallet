// components/dialogs/walletsTestKit.ts — the wallets in the browser, as the app gives them to Settings, for its tests.
import { METAMASK_WALLET, type BrowserWallet } from '../../domain/AssetDTO';
import type { BrowserWalletView } from '../Props';
import type { WalletSwitch } from '../../integrations/metamask/useWalletSwitches';

export const RABBY: BrowserWallet = { key: 'wallet:io.rabby', name: 'Rabby', icon: 'data:image/svg+xml;base64,PHN2Zy8+' };

type Over = Partial<Omit<BrowserWalletView, 'wallet' | 'switch'>> & { switch?: Partial<WalletSwitch> };

/** A wallet found in this browser and not connected, but for what `over` says. */
export const walletView = (wallet: BrowserWallet, over: Over = {}): BrowserWalletView => ({
  here: true, on: false, given: [], ...over,
  wallet, switch: { asking: false, refused: false, turn: vi.fn(), forgetRefusal: vi.fn(), ...over.switch },
});
export const metaMaskView = (over: Over = {}): BrowserWalletView => walletView(METAMASK_WALLET, over);
