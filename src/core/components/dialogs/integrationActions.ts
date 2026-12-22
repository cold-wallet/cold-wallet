// components/dialogs/integrationActions.ts — what Settings says of the integrations, from the app's Props.
// Lives next to SettingsDialog (its only caller): it reads Props, so it doesn't belong in the React-free,
// components-independent src/core/ui/ or src/core/integrations/.
import type Props from '../Props';
import { keysSaved } from '../../integrations/integrationKeys';
import { sameAddress } from '../../integrations/metamask/scanQueue';
import { trackedAddresses } from '../../integrations/metamask/walletAddresses';

/** What these read of the app. */
export type IntegrationActionsProps = Pick<Props,
  'userData' | 'demoPage' | 'metaMaskHasProvider' | 'metaMaskSettingsEnabled' | 'metaMaskGiven' | 'metaMaskWallet'>;

/** Whether one tap is enough to switch an integration on, so that the list has a switch for it: its keys are
 *  saved, or, for MetaMask, which asks for nothing here, it is on this device (on, off, locked or never
 *  connected, whatever addresses the wallet has). Otherwise the row opens its settings, to set it up first. */
export const isConfigured = (props: IntegrationActionsProps, key: string): boolean =>
  (key === 'metamask' ? !!props.metaMaskHasProvider : keysSaved(props.userData.settings, key));

/** The wallet's EVM addresses (see trackedAddresses), those MetaMask could give: only addresses, as they are
 *  searched (its settings may come from an edited backup). The demo's is a sample, shown as it is. */
export function keptMetaMaskAddresses(props: IntegrationActionsProps): string[] {
  return props.demoPage ? Object.keys(props.userData.settings.metaMask?.accounts || {})
    : trackedAddresses(props.userData.settings).filter((a) => a.network === 'evm').map((a) => a.address);
}

/** The accounts MetaMask gives here, as the dashboard counts them (until it answers on this visit, those it
 *  gave last time). */
export const givenHere = (props: IntegrationActionsProps): string[] => props.metaMaskGiven ?? props.metaMaskWallet?.accounts ?? [];

/** The wallet's addresses MetaMask counts here: those it gives on this device, while it is on. */
export function metaMaskGives(props: IntegrationActionsProps): string[] {
  if (!props.metaMaskSettingsEnabled) return [];
  const given = givenHere(props);
  return keptMetaMaskAddresses(props).filter((a) => given.some((m) => sameAddress(m, a)));
}
