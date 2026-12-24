// components/dialogs/integrationActions.ts — what Settings says of the wallets in the browser, from the app's Props.
// Lives next to SettingsDialog (its only caller): it reads Props, so it doesn't belong in the React-free,
// components-independent src/core/ui/ or src/core/integrations/.
import type Props from '../Props';
import type { BrowserWallet } from '../../domain/AssetDTO';
import { connectedWallets } from '../../integrations/metamask/browserWallets';
import { sameAddress } from '../../integrations/metamask/scanQueue';
import { trackedAddresses } from '../../integrations/metamask/walletAddresses';

/** What these read of the app. */
export type IntegrationActionsProps = Pick<Props, 'userData' | 'demoPage' | 'browserWallets'>;

/** The open wallet's EVM addresses (see trackedAddresses), those a wallet in the browser could give: only addresses, as
 *  they are searched (its settings may come from an edited backup). */
export const evmAddresses = (props: IntegrationActionsProps): string[] =>
  trackedAddresses(props.userData.settings).filter((a) => a.network === 'evm').map((a) => a.address);

/** The connected wallets in the browser that give an address here, first the one it is counted under. */
export function walletsGiving(props: IntegrationActionsProps, address: string): BrowserWallet[] {
  const order = connectedWallets(props.userData.settings).map((w) => w.key);
  return props.browserWallets.filter((v) => v.on && v.given.some((a) => sameAddress(a, address))).map((v) => v.wallet)
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
