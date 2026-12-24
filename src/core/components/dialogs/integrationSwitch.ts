// components/dialogs/integrationSwitch.ts — the switch of a wallet in the browser, pressed in the list or in its own
// settings (see BrowserWallets, BrowserWalletConfig), and what it says.
import type { BrowserWalletView } from "../Props";

/** Its switch pressed: it shows on while the wallet is asked too, so that it can be called off (see
 *  useWalletSwitches). */
export const flipWallet = (view: BrowserWalletView): void => view.switch.turn(!(view.switch.asking || view.on));

/** (it may wait for as long as it isn't opened) */
export const askingWallet = (name: string) => `Connecting… Allow it in ${name}.`;
export const walletRefused = (name: string) => `Not allowed in ${name}. Open it and try again.`;
