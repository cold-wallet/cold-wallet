/** A new random key for the wallet's cached balances (256 bits, base64), kept inside the wallet's
 *  encrypted data (UserData.cacheKey); see web/storage/walletCache. */
export function newCacheKey(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
}

/** Whether `value` is a cache key this version can use (one made by newCacheKey). Anything else (a
 *  damaged or edited backup) is replaced with a new one. */
export function isCacheKey(value: unknown): value is string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
    try {
        return atob(value).length === 32;
    } catch {
        return false;
    }
}
