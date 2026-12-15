import {errorShape, onDevSite, probe, PROBES, shapeOf} from './accountProbe';

describe('the probe of an exchange\'s accounts', () => {
  it('shows the shape of an answer without amounts, ids or names', () => {
    expect(shapeOf({
      USDT: {balance: '123.45', borrow: '-7', available: 0, status: 'active'},
      list: [{id: '8f3a9c1e-77aa', name: 'My savings', amount: 5, ccy: 'BTC'}, {}, {}, {}, {}],
      '1234567': 'x', Savings: 'x', TRADING2: 'x', 'WBT-HOLD': 'x',
      ok: true, none: null,
    }, 0, '', new Set(['USDT', 'WBT']))).toEqual({
      USDT: {balance: '+', borrow: '-', available: '0', status: 'active'},
      'WBT-HOLD': 'x',
      list: [{id: 's', name: 's', amount: '+', ccy: 'BTC'}, {}, {}, '…5 in all'],
      k: 'x',
      ok: true, none: null,
    });
    // (an asset's code is said under a key for one; elsewhere a code may be an id or a name)
    expect(shapeOf([{asset: 'USDT', market: 'BTC_PERP', alias: 'SAVINGS2', id: 'A1B2C3D4', label: 'Savings', state: 'open'}]))
      .toEqual([{asset: 'USDT', market: 'BTC_PERP', alias: 's', id: 's', label: 's', state: 'open'}]);
    // (one word in lower case is said; a name, one with digits or a long one isn't)
    expect([shapeOf('Savings 2024'), shapeOf('a'.repeat(30)), shapeOf('1e-8'), shapeOf('42')]).toEqual(['s', 's', '+', '+']);
  });

  it('says an error by its kind and words, without numbers', () => {
    class AuthenticationError extends Error {}
    expect(errorShape(new AuthenticationError('whitebit {"code":30,"message":"not allowed for key 1234567"}')))
      .toEqual({error: 'AuthenticationError', said: 'whitebit {"code":30,"message":"not allowed for key #"}'});
  });

  it('asks only what reads, each on its own: one that fails takes nothing from the rest', async () => {
    expect(PROBES.whitebit.map(([m]) => m).filter((m) => /Invest$|Close|Withdraw|Transfer|Create|Delete|Edit|Order|Block/.test(m))).toEqual([]);
    const asked: string[] = [];
    const instance: Record<string, unknown> = Object.fromEntries(PROBES.whitebit.map(([m]) => [m, async () => {
      asked.push(m);
      if (m === 'v4PrivatePostMainAccountSmartInvestments') throw new Error('not allowed');
      return {BTC: '1', A1B2C3: '1'};
    }]));
    // (its currencies are known once its markets are: those keys are said)
    instance.loadMarkets = async function (this: Record<string, unknown>) { this.currencies = {BTC: {id: 'BTC'}}; };
    const found = await probe('whitebit', instance);
    expect(asked).toEqual(PROBES.whitebit.map(([m]) => m));
    expect(found.v4PrivatePostMainAccountSmartInvestments).toEqual({error: 'Error', said: 'not allowed'});
    expect(found.v4PrivatePostCollateralAccountBalance).toEqual({BTC: '+', k: '+'});
  });

  it('is only on the dev site and this computer', () => {
    expect(['dev.cold-wallet.app', 'localhost', 'cold-wallet.app', 'www.cold-wallet.app'].map((h) => onDevSite(h))).toEqual([true, true, false, false]);
  });
});
