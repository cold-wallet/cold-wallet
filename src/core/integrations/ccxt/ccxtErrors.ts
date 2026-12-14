/** Failure codes of ccxtConnector.loadUserData that won't pass on a retry: the exchange rejected the
 *  keys (or they lack a permission), or ccxt doesn't know the exchange. */
export const CCXT_REJECTED = 401;
export const CCXT_UNKNOWN_EXCHANGE = 404;
/** It couldn't be reached, or is too busy to answer: nothing is known of the keys. */
export const CCXT_NO_ANSWER = 503;
/** It is there, but doesn't let a page in a browser read its answers. (Looked into only where
 *  it hasn't answered before; no status an exchange answers with.) */
export const CCXT_CLOSED = -1;
/** It turned down the time the request was made at. */
export const CCXT_CLOCK = -2;
/** The keys have characters a request can't carry (another keyboard layout): nothing was sent. */
export const CCXT_LETTERS = -3;
/** Not all it asks for was given: its balances weren't asked for. */
export const CCXT_MISSING = -4;
/** It asks for something the app has no field for (a user id, a wallet's key). */
export const CCXT_UNSUPPORTED = -5;
/** The secret isn't in the form this exchange gives it in: no request could be signed, and none was sent. */
export const CCXT_UNSIGNED = -6;
/** Our proxy didn't ask it: it failed or can't be reached; it has too many requests; or too many keys the exchange
 *  doesn't know came from here, and it passes on none for a while. Nothing is known of the exchange or the keys. */
export const CCXT_PROXY_FAILED = -7;
export const CCXT_PROXY_BUSY = -8;
export const CCXT_PROXY_STOPPED = -9;
/** The keys are limited to IP addresses: ours, that of the proxy, or this device's isn't one of them. */
export const CCXT_OUR_ADDRESS = -10;
export const CCXT_YOUR_ADDRESS = -11;
