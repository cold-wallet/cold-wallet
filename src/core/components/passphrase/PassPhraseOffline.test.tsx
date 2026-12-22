// The strength check is loaded only when it is needed; here it can't be (offline, a chunk that
// didn't load): that is said as such, not as a weak pass-phrase.
import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type { SettingsProps } from '../dialogs/settingsNav';
import PassPhraseSettings from './PassPhraseSettings';

vi.mock('@zxcvbn-ts/core', () => { throw new Error('offline'); });

it("says the strength check couldn't load, never that the pass-phrase is weak", async () => {
  const props = {
    vaultInfo: null,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.abc', demo: false },
    verifyPin: vi.fn(async () => ({ pinKey: null, proof: null })),
    setPassPhrase: vi.fn(),
    setPassPhraseSettingsRequested: vi.fn(),
    setImportOrExportSettingRequested: vi.fn(),
  } as unknown as SettingsProps;
  render(<PassPhraseSettings props={props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
  '2580'.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
  fireEvent.click(await screen.findByText('Use my own pass-phrase'));
  fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'Velvet otters juggle 41 spicy comets at dawn' } });
  const statuses = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
  await waitFor(() => expect(statuses()).toMatch(/couldn't load the strength check/), { timeout: 5000 });
  expect(statuses()).not.toMatch(/Too easy to guess/);
});
