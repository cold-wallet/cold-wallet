import { createContext } from 'react';

/** In the demo, asks to connect one's own instead (see RealWalletNeeded): given what, "an address of your own". */
const AskRealWallet = createContext<(what: string) => void>(() => undefined);
export default AskRealWallet;
