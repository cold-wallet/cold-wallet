import React, { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import usePassPhraseJustSet from './usePassPhraseJustSet';

describe('usePassPhraseJustSet', () => {
  it('stays while the export is shown (StrictMode too), and is forgotten once it is left', () => {
    const hook = renderHook(({ shown }) => usePassPhraseJustSet(shown), {
      initialProps: { shown: true },
      wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
    });
    act(() => hook.result.current[1](true));
    hook.rerender({ shown: true });
    expect(hook.result.current[0]).toBe(true);
    hook.rerender({ shown: false });
    expect(hook.result.current[0]).toBe(false);
    hook.rerender({ shown: true });
    expect(hook.result.current[0]).toBe(false);
  });
});
