import {errorKind, withoutQuery} from "./errorKind";

describe('errorKind', () => {
    it('says the name, the code and the status, and nothing of the text', () => {
        const refused = Object.assign(new Error('htx GET https://api.test/v1?AccessKeyId=KEY'), {name: 'AuthenticationError', status: 401});
        expect(errorKind(refused)).toBe('AuthenticationError 401');
        expect(errorKind({code: '50111', msg: 'Invalid OK-ACCESS-KEY'})).toBe('50111');
        expect(errorKind({name: 'AxiosError', code: 'ERR_NETWORK', response: {status: 502}})).toBe('AxiosError ERR_NETWORK 502');
    });

    it('takes no text for a name or a code', () => {
        expect(errorKind({name: 'asked with KEY', code: 'x'.repeat(41)})).toBe('Error');
        expect(errorKind('asked with KEY')).toBe('Error');
        expect(errorKind(null)).toBe('Error');
        expect(errorKind({})).toBe('Error');
    });
});

it('withoutQuery leaves the rest of the text as it is', () => {
    expect(withoutQuery('htx GET https://api.test/v1/accounts?AccessKeyId=KEY&Signature=S 500 busy, see https://help.test/a'))
        .toBe('htx GET https://api.test/v1/accounts 500 busy, see https://help.test/a');
    expect(withoutQuery('Is it on?')).toBe('Is it on?');
});
