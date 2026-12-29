import { afterEach, expect, it, vi } from 'vitest';
import { askedToLeave, page } from './page';

afterEach(() => { vi.restoreAllMocks(); });

it('tells a load the app asked for, until it is taken back', () => {
  // (a test page can't navigate: jsdom only says so)
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(window, 'stop').mockImplementation(() => undefined);
  expect(askedToLeave()).toBe(false);
  for (const leave of [() => page.reload(), () => page.go('/demo')]) {
    leave();
    expect(askedToLeave()).toBe(true);
    page.stop();
    expect(askedToLeave()).toBe(false);
  }
});
