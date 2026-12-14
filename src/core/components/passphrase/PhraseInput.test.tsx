import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { PhraseInput } from './PassPhraseDialog';

afterEach(() => vi.unstubAllGlobals());

// (a browser offers to save what is typed into a password field)
it('hides the pass-phrase without being a password field, and lets none be copied until it is shown', () => {
  vi.stubGlobal('CSS', { supports: (name: string) => name === '-webkit-text-security' });
  render(<PhraseInput label="Pass-phrase" value="made up words" onChange={() => undefined} />);
  const field = screen.getByPlaceholderText('Pass-phrase') as HTMLInputElement;
  expect([field.type, field.className, field.autocomplete]).toEqual(['text', 'is-masked', 'off']);
  expect(fireEvent.copy(field)).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Show' }));
  expect([field.type, field.className]).toEqual(['text', '']);
  expect(fireEvent.copy(field)).toBe(true);
});

it('is a password field where the browser can not hide the text with CSS', () => {
  vi.stubGlobal('CSS', { supports: () => false });
  render(<PhraseInput label="Pass-phrase" value="" onChange={() => undefined} />);
  expect((screen.getByPlaceholderText('Pass-phrase') as HTMLInputElement).type).toBe('password');
});
