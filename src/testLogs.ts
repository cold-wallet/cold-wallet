// testLogs.ts — what the tests let the app log. A warning or an error in the console that a test file hasn't named
// fails the test it came in (see setupTests.ts): the log of a run then shows what went wrong, and nothing else.
import { format } from 'util';

const expected: RegExp[] = [];
const unexpected: string[] = [];

/** Warnings and errors the tests of this file bring about on purpose (a request that fails, a wrong PIN): left out of
 *  the log. Called once, at the top of the file. */
export const expectLogs = (...messages: RegExp[]): void => { expected.push(...messages); };

/** What the whole app logs in a test, where no source of prices can be reached: how much of it comes depends on how
 *  long the test takes. */
export const NO_SOURCES = /^Error fetching (currencies|prices|rates|exchange rates|market caps) from /;

/** Takes what is logged as a warning or an error from here on. */
export function watchLogs(on: Pick<Console, 'warn' | 'error'> = console): void {
  (['warn', 'error'] as const).forEach((kind) => {
    const log = on[kind];
    on[kind] = (...args: unknown[]) => {
      const message = format(...args);
      if (expected.some((of) => of.test(message))) return;
      log(...args);
      // (whether an update comes inside act(...) can depend on how fast the computer is: shown, but fails nothing)
      if (!message.includes('not wrapped in act(')) unexpected.push(message);
    };
  });
}

/** Throws if there was one since the last time it was asked. */
export function checkLogs(): void {
  const found = unexpected.splice(0);
  if (found.length) throw new Error(`Logged, and not expected here (see expectLogs in testLogs.ts):\n${found.join('\n')}`);
}
