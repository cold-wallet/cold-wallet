import React from 'react';
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import WordGridInput from './WordGridInput';
import WORDS from '../../services/passPhraseWords';
import { loadGeneratedWordSet } from '../../services/passPhrase';

const PHRASE = ['lurk', 'service', 'stonework', 'clump', 'awry', 'rehab'];
const field = (n: number) => screen.getByLabelText(`Word ${n}`) as HTMLInputElement;
const submitButton = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;

/** the fields, once the pass-phrase words they know are here */
async function grid() {
  const onSubmit = vi.fn();
  render(<WordGridInput onSubmit={onSubmit} />);
  await act(async () => { await loadGeneratedWordSet(); });
  return onSubmit;
}

describe('WordGridInput', () => {
  it('uses real pass-phrase words in these tests', () => {
    PHRASE.forEach((w) => expect(WORDS).toContain(w));
  });

  it('says whether anything is typed in any field', () => {
    const onEdit = vi.fn();
    render(<WordGridInput onSubmit={vi.fn()} onEdit={onEdit} />);
    fireEvent.change(field(2), { target: { value: 'lurk' } });
    expect(onEdit).toHaveBeenLastCalledWith(true);
    fireEvent.change(field(2), { target: { value: '' } });
    expect(onEdit).toHaveBeenLastCalledWith(false);
  });

  it('goes on to the next word with Space or Enter, and back with Backspace in an empty field', async () => {
    await grid();
    expect(document.activeElement).toBe(field(1));
    fireEvent.change(field(1), { target: { value: 'lurk' } });
    fireEvent.keyDown(field(1), { key: ' ' });
    expect(document.activeElement).toBe(field(2));
    fireEvent.keyDown(field(2), { key: ' ' }); // nothing typed yet: stays
    expect(document.activeElement).toBe(field(2));
    fireEvent.change(field(2), { target: { value: 'service' } });
    fireEvent.keyDown(field(2), { key: 'Enter' });
    expect(document.activeElement).toBe(field(3));
    fireEvent.keyDown(field(3), { key: 'Backspace' });
    expect(document.activeElement).toBe(field(2));
  });

  it('goes on after a space typed on a phone keyboard (no key event for it)', async () => {
    await grid();
    fireEvent.change(field(1), { target: { value: 'lurk ' } });
    expect(field(1).value).toBe('lurk');
    expect(document.activeElement).toBe(field(2));
  });

  it('takes only small letters a–z', async () => {
    await grid();
    fireEvent.change(field(1), { target: { value: 'Lu1rk.' } });
    expect(field(1).value).toBe('lurk');
  });

  it('fills every field from a pasted phrase, also a numbered list, and submits it joined', async () => {
    const onSubmit = await grid();
    fireEvent.paste(field(1), { clipboardData: { getData: () => '1. Lurk\n2. service\n3. stonework\n4. clump\n5. awry\n6. rehab' } });
    expect(PHRASE.map((_, i) => field(i + 1).value)).toEqual(PHRASE);
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledWith(PHRASE.join(' '));
  });

  it('fills from the field pasted into when the paste has fewer words', async () => {
    await grid();
    fireEvent.paste(field(3), { clipboardData: { getData: () => 'stonework clump' } });
    expect(field(3).value).toBe('stonework');
    expect(field(4).value).toBe('clump');
    expect(field(1).value).toBe('');
  });

  it('points out a word that is not one of the pass-phrase words, and waits for all six', async () => {
    const onSubmit = await grid();
    expect(submitButton().disabled).toBe(true);
    PHRASE.forEach((w, i) => fireEvent.change(field(i + 1), { target: { value: i === 2 ? 'stonewrok' : w } }));
    act(() => field(1).focus());
    await waitFor(() => expect(screen.getByText(/Word 3 isn't one of the pass-phrase words/)).toBeTruthy());
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(field(3), { target: { value: 'stonework' } });
    act(() => field(1).focus());
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.keyDown(field(6), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith(PHRASE.join(' '));
  });

  it('hides the words except where one is typed, until shown', async () => {
    await grid();
    fireEvent.change(field(1), { target: { value: 'lurk' } });
    act(() => field(2).focus());
    expect(field(1).className).toContain('is-masked');
    expect(field(2).className).not.toContain('is-masked');
    fireEvent.click(screen.getByText('Show words'));
    expect(field(1).className).not.toContain('is-masked');
  });

  it('says to switch to English letters when another layout is typed', async () => {
    await grid();
    fireEvent.change(field(1), { target: { value: 'лурк' } });
    expect(field(1).value).toBe('');
    expect(screen.getByText(/switch the keyboard to English/)).toBeTruthy();
    fireEvent.change(field(1), { target: { value: 'lurk' } });
    expect(screen.queryByText(/switch the keyboard to English/)).toBeNull();
  });

  it('hides words as a password field where CSS masking is not available', async () => {
    await grid();
    fireEvent.change(field(1), { target: { value: 'lurk' } });
    act(() => field(2).focus());
    const css = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');
    expect(field(1).type).toBe(css ? 'text' : 'password');
    expect(field(2).type).toBe('text');
  });
});

