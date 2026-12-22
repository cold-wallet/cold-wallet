// Polyfills for Node.js built-ins in browser
import { Buffer } from 'buffer';
import process from 'process';

// Make available globally
const globals = window as unknown as Record<string, unknown>;
globals.Buffer = Buffer;
globals.process = process;
globals.global = window;

// Export for TypeScript
export {};
