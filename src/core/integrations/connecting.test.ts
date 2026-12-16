import {refusalText} from './connecting';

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
