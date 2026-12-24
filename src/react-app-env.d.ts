/// <reference types="react-scripts" />

/** The provider of a wallet in the browser (EIP-1193), as it is asked here. */
interface EthereumProvider {
    /** MetaMask's (and that of some that would pass for it) */
    isMetaMask?: boolean;
    request<T = unknown>(args: { method: string, params?: unknown[] }): Promise<T>;
    on(event: string, listener: (...args: never[]) => void): void;
    removeListener(event: string, listener: (...args: never[]) => void): void;
}

interface Window {
    /** one of the wallets in the browser, or none: with several, whichever took the place */
    ethereum?: EthereumProvider;
}

// declare module '*.pdf' {
//     const src: string;
//     export default src;
// }
