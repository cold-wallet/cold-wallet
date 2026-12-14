/** Second names ccxt had for the same exchange and dropped: wallets have integrations saved under them. */
const RENAMED: Record<string, string> = {coinbaseadvanced: 'coinbase', gateio: 'gate', huobi: 'htx'};
/** An exchange's name in ccxt now, by the name it is saved under. */
export const ccxtName = (exchange: string) =>
    Object.prototype.hasOwnProperty.call(RENAMED, exchange) ? RENAMED[exchange] : exchange;
