import { expect, it } from 'vitest';
import { onDevSite } from './devSite';

it('is the dev site and this computer, not the app\'s own address', () => {
  expect(['dev.cold-wallet.app', 'localhost', '127.0.0.1', 'cold-wallet.app', 'www.cold-wallet.app'].map((h) => onDevSite(h)))
    .toEqual([true, true, true, false, false]);
});
