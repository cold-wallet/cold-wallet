import { checkLogs, expectLogs, watchLogs } from './testLogs';

expectLogs(/^on purpose: /);

/** a console watched as the tests' own is (see setupTests.ts), and what it shows */
function watched() {
  const shown: unknown[][] = [];
  const to = { warn: (...a: unknown[]) => { shown.push(a); }, error: (...a: unknown[]) => { shown.push(a); } };
  watchLogs(to);
  return { to, shown };
}

it.each(['warn', 'error'] as const)('an unexpected %s is shown, and fails the test it comes in, once', (kind) => {
  const { to, shown } = watched();
  to[kind]('something broke:', new Error('why'));
  expect(shown).toHaveLength(1);
  expect(checkLogs).toThrow(/something broke: .*why/);
  expect(checkLogs).not.toThrow();
});

it('one the file expects is left out; the rest of them still count', () => {
  const { to, shown } = watched();
  to.warn('on purpose:', 'offline');
  expect(shown).toEqual([]);
  expect(checkLogs).not.toThrow();
  to.warn('not on purpose: offline');
  expect(checkLogs).toThrow(/not on purpose/);
});

it('an update outside act(...) is shown but fails nothing: whether it comes there can depend on the computer', () => {
  const { to, shown } = watched();
  to.error('Warning: An update to %s inside a test was not wrapped in act(...).', 'Form');
  expect(shown).toHaveLength(1);
  expect(checkLogs).not.toThrow();
});
