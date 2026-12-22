/// <reference types="react-scripts" />

/** MetaMask's provider (EIP-1193), as it is asked here: there only where MetaMask (or another such wallet) is. */
interface EthereumProvider {
    request<T = unknown>(args: { method: string, params?: unknown[] }): Promise<T>;
    on(event: string, listener: (...args: never[]) => void): void;
    removeListener(event: string, listener: (...args: never[]) => void): void;
}

interface Window {
    ethereum?: EthereumProvider;
}

// declare module '*.pdf' {
//     const src: string;
//     export default src;
// }
