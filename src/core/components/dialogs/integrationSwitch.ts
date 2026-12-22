// components/dialogs/integrationSwitch.ts — whether an integration is on as its switch shows it, and MetaMask's
// switch, pressed in the list or in its own settings (see SettingsDialog, MetaMaskConfig).
import type { SettingsProps } from "./settingsNav";
import { isSwitchedOn } from "../../integrations/integrationKeys";

/** Whether an integration is on, as its switch shows it. */
export function integrationEnabled(props: SettingsProps, key: string): boolean {
  // MetaMask: on only where it is on this device: the wallet (and its backups) keeps it on for those that have
  // it; elsewhere its addresses are the wallet's own (see walletAddresses)
  if (key === 'metamask') return props.metaMaskSettingsEnabled && (props.metaMaskHasProvider || !!props.demoPage);
  return isSwitchedOn(props.userData.settings, key);
}

/** MetaMask's switch pressed, in the list or its own settings: it shows on while MetaMask is asked too, so that
 *  it can be called off (see useMetaMaskSwitch). */
export function flipMetaMask(props: SettingsProps): void {
  props.metaMaskSwitch.turn(!(props.metaMaskSwitch.asking || integrationEnabled(props, 'metamask')));
}
/** (it may wait for as long as it isn't opened) */
export const ASKING_METAMASK = 'Connecting… Allow it in MetaMask.';
export const METAMASK_REFUSED = 'Not allowed in MetaMask. Open it and try again.';
