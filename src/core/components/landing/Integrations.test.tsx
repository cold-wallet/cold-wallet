// The landing's list of integrations: every exchange that can be connected, once, and none that can't.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PROXY_HOSTS } from '../../../../proxy/exchanges';
import { DIRECT, needsFixedAddress } from '../../integrations/ccxt/exchangeProxy';
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';
import { networkOf, sourceIconUrl } from '../../ui/assetIcons';
import Integrations from './Integrations';
import { EVM, EXCHANGES, KNOWN, OTHERS } from './sources';

it('names every exchange that can be connected, once, and none that cannot', () => {
  const offered = ['binance', ...DIRECT, ...Object.keys(PROXY_HOSTS)];
  const can = [...new Set(offered)].filter((id) => !needsFixedAddress(id)).map(exchangeTitle);
  expect([...KNOWN.map(exchangeTitle), ...OTHERS].sort()).toEqual(can.sort());
  expect(OTHERS).not.toContain('Bithumb');
});

it('has the mark of each exchange and network it shows with one', () => {
  expect(KNOWN.filter((id) => !sourceIconUrl(id))).toEqual([]);
  expect(EVM.filter((id) => !networkOf(id)?.icon)).toEqual([]);
});

it('says how many there are, and names the others when asked', () => {
  const { container } = render(<Integrations />);
  expect(screen.getByRole('heading', { name: `${EXCHANGES.length} exchanges` })).toBeTruthy();
  const rest = container.querySelector('.integ__rest')!;
  expect(rest.classList.contains('all')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: `Show all ${EXCHANGES.length} exchanges` }));
  expect(rest.classList.contains('all')).toBe(true);
  expect(screen.queryByRole('button')).toBeNull();
});
