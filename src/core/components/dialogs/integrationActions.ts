// components/dialogs/integrationActions.ts — quick enable/disable from the integrations LIST.
// Unlike the per-integration config Save (which validates the typed inputs and then
// stateReset-closes the window), the list toggle is a shortcut for ALREADY-configured
// integrations: it validates the SAVED credentials and persists only the enabled flag,
// keeping the settings window open. Reuses the real service api-clients for validation.
// Lives next to SettingsDialog (its only caller): it calls APIs and writes settings via
// Props, so it doesn't belong in the React-free, components-independent src/core/ui/.
import binanceApiClient from '../../integrations/binance/binanceApiClient';
import okxApiClient from '../../integrations/okx/okxApiClient';
import ccxtConnector from '../../integrations/ccxt/ccxtConnector';
import Props from '../Props';
import { withSettings } from '../../domain/UserData';
import { sameAddress } from '../../integrations/metamask/scanQueue';
import { walletAddresses } from '../../integrations/metamask/walletAddresses';

/** Whether one tap is enough to switch an integration on, so that the list has a switch for it: its keys are
 *  saved, or, for MetaMask, which asks for nothing here, it is on this device (on, off, locked or never
 *  connected, whatever addresses the wallet has). Otherwise the row opens its settings, to set it up first. */
export function isConfigured(props: Props, key: string): boolean {
  const s = props.userData.settings;
  switch (key) {
    case 'binance': return !!(s.binanceIntegrationApiKey && s.binanceIntegrationApiSecret);
    case 'okx': return !!(s.okxIntegrationApiKey && s.okxIntegrationApiSecret && s.okxIntegrationPassPhrase);
    case 'monobank': return !!s.monobankIntegrationToken;
    case 'metamask': return !!props.metaMaskHasProvider;
    default: { const c = s.integrations && s.integrations[key]; return !!(c && c.apiKey && c.apiSecret); }
  }
}

/** The wallet's addresses (see walletAddresses): only addresses, as they are searched (its settings may
 *  come from an edited backup). The demo's is a sample, shown as it is. */
export function keptMetaMaskAddresses(props: Props): string[] {
  return props.demoPage ? Object.keys(props.userData.settings.metaMask?.accounts || {})
    : walletAddresses(props.userData.settings);
}

/** The accounts MetaMask gives here, as the dashboard counts them (until it answers on this visit, those it
 *  gave last time). */
export const givenHere = (props: Props): string[] => props.metaMaskGiven ?? props.metaMaskWallet?.accounts ?? [];

/** The wallet's addresses MetaMask counts here: those it gives on this device, while it is on. */
export function metaMaskGives(props: Props): string[] {
  if (!props.metaMaskSettingsEnabled) return [];
  const given = givenHere(props);
  return keptMetaMaskAddresses(props).filter((a) => given.some((m) => sameAddress(m, a)));
}

/** Set the temporary (pending) enabled flag that drives the switch UI. (Not MetaMask's: see useMetaMaskSwitch.) */
export function setTempEnabled(props: Props, key: string, v: boolean): void {
  switch (key) {
    case 'binance': props.setBinanceSettingsEnabled(v); break;
    case 'okx': props.setOkxSettingsEnabled(v); break;
    case 'monobank': props.setMonobankSettingsEnabled(v); break;
    default: setCcxtSwitch(props, key, v);
  }
}

/** Show a ccxt exchange's switch on or off, leaving the others as they are now (one may have been turned since). */
export function setCcxtSwitch(props: Props, key: string, v: boolean): void {
  props.setEnabledCcxtIntegrations((now) => { const set = new Set(now); v ? set.add(key) : set.delete(key); return set; });
}

/** Persist only the enabled flag to userData (keeps the settings window open). */
export function persistEnabled(props: Props, key: string, v: boolean): void {
  props.changeUserData((now) => {
    switch (key) {
      case 'binance': return withSettings(now, { binanceIntegrationEnabled: v });
      case 'okx': return withSettings(now, { okxIntegrationEnabled: v });
      case 'monobank': return withSettings(now, { monobankIntegrationEnabled: v });
      default: {
        const saved = now.settings.integrations?.[key];
        return saved ? withSettings(now, { integrations: { ...now.settings.integrations, [key]: { ...saved, enabled: v } } }) : now;
      }
    }
  });
}

/** Validate the SAVED credentials via the real API; loads the integration data on success. */
export async function validateSavedCredentials(props: Props, key: string): Promise<boolean> {
  const s = props.userData.settings;
  try {
    if (key === 'binance') {
      const info = await binanceApiClient.getUserInfoAsync(s.binanceIntegrationApiKey || '', s.binanceIntegrationApiSecret || '', props.binanceCurrencies, props.binanceUserData);
      if (info && info.account && info.account.balances) { props.setBinanceUserData(info); return true; }
      return false;
    }
    if (key === 'okx') {
      const info = await okxApiClient.getUserInfo(s.okxIntegrationApiKey || '', s.okxIntegrationApiSecret || '', s.okxIntegrationPassPhrase || '', s.okxIntegrationSubAccountName, props.okxCurrencies, props.okxUserData);
      if (info && (info.subAccountBalances || info.spotAccountBalances)) { props.setOkxUserData(info); return true; }
      return false;
    }
    if (key === 'monobank') {
      const resp = await props.checkMonobankToken(s.monobankIntegrationToken || '');
      return !!(resp && resp.success && resp.result);
    }
    const cfg = s.integrations && s.integrations[key];
    if (!cfg) return false;
    const resp = await ccxtConnector.loadUserData(key, cfg.apiKey || '', cfg.apiSecret || null, cfg.password || null, cfg.additionalSetting || null);
    if (resp && resp.success) { props.setCcxtUserData((now) => ({ ...now, [key]: resp.result || [] })); return true; }
    return false;
  } catch (e) {
    console.info(e);
    return false;
  }
}
