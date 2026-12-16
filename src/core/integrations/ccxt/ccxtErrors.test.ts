import { describe, expect, it } from 'vitest';
import { answerOf, refusalIn, tieAnswers, told } from './ccxtErrors';

describe('tieAnswers', () => {
  /** An exchange's checks as ccxt has them: one that finds something wrong throws; it keeps the last answer of all. */
  const exchange = () => {
    const instance = {
      last_http_response: undefined as unknown,
      handleErrors(_code: number, _reason: string, _url: string, _method: string, _headers: unknown, body: string) {
        this.last_http_response = body;
        if (body.includes('"code":"1')) throw new Error(`said no: ${body}`);
        return undefined;
      },
      handleHttpStatusCode(code: number, _reason: string, _url: string, _method: string, body: string) {
        if (code >= 500) throw new Error(`${code}: ${body}`);
      },
    };
    tieAnswers(instance);
    return instance;
  };
  const caught = (ask: () => unknown) => { try { ask(); } catch (e) { return e; } throw new Error('nothing was thrown'); };

  it('gives each error the answer it came of, though another came after it', () => {
    const instance = exchange();
    const first = caught(() => instance.handleErrors(400, '', '', 'GET', {}, '{"code":"101030"}'));
    instance.handleErrors(200, '', '', 'GET', {}, '{"code":"200000"}');
    const second = caught(() => instance.handleHttpStatusCode(503, '', '', 'GET', 'maintenance'));
    expect([answerOf(first), answerOf(second), instance.last_http_response]).toEqual(['{"code":"101030"}', 'maintenance', '{"code":"200000"}']);
  });

  it('passes on what the checks give where nothing is wrong', () => {
    expect(exchange().handleErrors(200, '', '', 'GET', {}, '{"code":"200000"}')).toBeUndefined();
  });

  it('has no answer for an error that came of none, and keeps the first one given; it is not written out with the error', () => {
    const e = new Error('no answer');
    expect(answerOf(e)).toBeUndefined();
    told(e, {code: 1});
    told(e, 'another');
    expect([answerOf(e), Object.keys(e)]).toEqual(['{"code":1}', []]);
  });
});

describe('refusalIn', () => {
  it('is null for an answer that says nothing of a refusal', () => {
    expect([refusalIn('kucoin', {code: '200000'}), refusalIn('htx', []), refusalIn('htx', undefined)]).toEqual([null, null, null]);
  });
});
