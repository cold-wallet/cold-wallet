import {onState, refusalText} from './connecting';
import {fail} from '../refresh/refreshState';
import {accountTitleOf} from './ccxt/exchangeAccounts';

describe("what is said of an exchange's accounts", () => {
    it.each([
        [[], 'Gate didn’t give the balances of its other account. Check the keys’ permissions.'],
        [['Earn'], 'Gate didn’t give the balances of its Earn account. Check the keys’ permissions.'],
        [['Earn', 'Futures'], 'Gate didn’t give the balances of its Earn and Futures accounts. Check the keys’ permissions.'],
        [['Earn', 'Futures', 'Isolated Margin'], 'Gate didn’t give the balances of its Earn, Futures and Isolated Margin accounts. Check the keys’ permissions.'],
    ])('not given (%j)', (accounts, said) => {
        expect(refusalText('no-account', 'Gate', 'keys', accounts)).toBe(said);
    });

    it('not read: its balances, or theirs, may be out of date', () => {
        expect([refusalText('account-failed', 'Gate', 'keys', 'Earn'), refusalText('account-failed', 'Gate', 'keys', ['Earn', 'Futures'])]).toEqual([
            'Couldn’t read the Earn account of Gate, so its balances may be missing or out of date.',
            'Couldn’t read the Earn and Futures accounts of Gate, so their balances may be missing or out of date.']);
    });
});

it('a private key that is not one is told as such, and how it is given', () => {
    expect(refusalText('not-a-key', 'Revolut X', 'keys'))
        .toBe('This doesn’t look like a private key for Revolut X. Copy it again, all of it, with its BEGIN and END lines.');
});

it("a key that isn't an account's is told as such, not as one the exchange turned down", () => {
    expect(refusalText('account-key', 'Gemini', 'keys'))
        .toBe('This doesn’t look like Gemini’s account API key (it starts with account-). Master keys can’t be used here.');
});

describe('an account named from its refresh scope', () => {
    it.each([
        ['ccxt:gate/isolated margin', 'Isolated Margin'],
        ['ccxt:gate/btc futures', 'BTC Futures'],
        ['ccxt:kucoin/earn', 'Earn'],
        ['ccxt:gate', ''],
    ])('%s: "%s"', (key, title) => {
        expect(accountTitleOf(key)).toBe(title);
    });
});

describe('what the form says of the accounts of an exchange', () => {
    const T = 1_700_000_000_000;
    const refused = (s: Parameters<typeof fail>[0], key: string) => fail(s, key, T, 'Not given', 'unavailable', false, 'no-account');
    const unread = (s: Parameters<typeof fail>[0], key: string) => fail(s, key, T, 'Not read', 'unavailable', false, 'account-failed');

    it('names those not given, then those not read; the list of integrations says neither', () => {
        const status = unread(refused(refused({}, 'ccxt:gate/earn'), 'ccxt:gate/isolated margin'), 'ccxt:gate/futures');
        expect(onState(status, 'gate', 'Gate', 'keys').note).toBe('Gate didn’t give the balances of its Isolated Margin and Earn accounts.'
            + ' Check the keys’ permissions. Couldn’t read the Futures account of Gate, so its balances may be missing or out of date.');
        expect(onState(status, 'gate', 'Gate', 'keys', false).failed).toBeUndefined();
    });

    it('in the order the exchange has them, whichever failed last', () => {
        const status = fail(refused({}, 'ccxt:gate/futures'), 'ccxt:gate/earn', T + 60_000, 'Not given', 'unavailable', false, 'no-account');
        expect(onState(status, 'gate', 'Gate', 'keys').note).toBe('Gate didn’t give the balances of its Futures and Earn accounts. Check the keys’ permissions.');
    });

    it('its own balances retried are said before one of its accounts', () => {
        const status = fail(refused({}, 'ccxt:gate/earn'), 'ccxt:gate', T + 60_000, 'No answer', 'retry');
        expect(onState(status, 'gate', 'Gate', 'keys')).toMatchObject({state: 'On', note: 'Couldn’t update all balances. Trying again…'});
        expect(onState(fail(status, 'ccxt:gate', T + 60_000, 'No answer', 'retry', true), 'gate', 'Gate', 'keys').note)
            .toBe('Gate didn’t give the balances of its Earn account. Check the keys’ permissions.');
    });

    it('its accounts retried while its own balances come: by their titles, in its order', () => {
        const status = fail(fail({}, 'ccxt:whitebit/collateral', T, 'No answer', 'retry'), 'ccxt:whitebit/main', T, 'No answer', 'retry');
        expect(onState(fail({}, 'ccxt:whitebit/collateral', T, 'No answer', 'retry'), 'whitebit', 'WhiteBIT', 'keys'))
            .toMatchObject({state: 'On', note: 'Couldn’t read the Collateral account of WhiteBIT. Trying again…'});
        expect(onState(status, 'whitebit', 'WhiteBIT', 'keys').note).toBe('Couldn’t read the Main and Collateral accounts of WhiteBIT. Trying again…');
        // (the list of integrations says it too: it isn't about the keys)
        expect(onState(status, 'whitebit', 'WhiteBIT', 'keys', false).note).toBe('Couldn’t read the Main and Collateral accounts of WhiteBIT. Trying again…');
        // (its own balances retried too: more than its accounts)
        expect(onState(fail(status, 'ccxt:whitebit', T, 'No answer', 'retry'), 'whitebit', 'WhiteBIT', 'keys').note).toBe('Couldn’t update all balances. Trying again…');
        // (one retried quietly reads as loading)
        expect(onState(fail({}, 'ccxt:whitebit/collateral', T, 'No answer', 'retry', true), 'whitebit', 'WhiteBIT', 'keys').note).toBe('Balances update automatically');
    });

    it('another of its accounts retried leaves it said', () => {
        const status = fail(refused({}, 'ccxt:gate/earn'), 'ccxt:gate/futures', T + 60_000, 'No answer', 'retry');
        expect(onState(status, 'gate', 'Gate', 'keys').note).toBe('Gate didn’t give the balances of its Earn account. Check the keys’ permissions.');
    });

    it('only those not read, when every one is given', () => {
        expect(onState(unread({}, 'ccxt:gate/futures'), 'gate', 'Gate', 'keys').note)
            .toBe('Couldn’t read the Futures account of Gate, so its balances may be missing or out of date.');
    });
});
