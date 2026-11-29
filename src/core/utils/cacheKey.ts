/** A new random key for the wallet's cached balances (256 bits, base64), kept inside the wallet's
 *  encrypted data (UserData.cacheKey); see web/storage/walletCache. */
export function newCacheKey(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
}
