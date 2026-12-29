// utils/devSite.ts — where the app says more of itself than on its own address.

/** The dev site and this computer: not the app's own address. */
export const onDevSite = (host = globalThis.location?.hostname): boolean =>
    host === 'dev.cold-wallet.app' || host === 'localhost' || host === '127.0.0.1';
