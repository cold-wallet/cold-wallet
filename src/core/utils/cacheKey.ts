/** A new random key (256 bits, base64) for what is kept of the wallet outside its own encrypted data:
 *  its cached balances (UserData.cacheKey, see web/storage/walletCache) or its history
 *  (UserData.historyKey, see web/storage/historyStore). Kept inside that encrypted data. */
export function newCacheKey(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
}

/** Whether `value` is such a key and this version can use it (one made by newCacheKey). Anything else (a
 *  damaged or edited backup) is replaced with a new one. */
export function isCacheKey(value: unknown): value is string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
    try {
        return atob(value).length === 32;
    } catch {
        return false;
    }
}
