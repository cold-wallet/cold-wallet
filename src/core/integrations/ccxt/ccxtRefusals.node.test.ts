// @vitest-environment node
import ccxt from 'ccxt';
import {ccxtName} from './ccxtNames';

/** What exchanges answered to a balance request signed with made-up keys (14 December 2026; Deepcoin, Gate EU, WEEX,
 *  Revolut X, BTSE, Coinmate, Binance.US and Bithumb: 20 December): status and body. */
const REFUSALS: [exchange: string, status: number, body: string][] = [
    ['apex', 200, '{"code":10002,"msg":"Api credential is invalid [apiKey=test-key]!","timeCost":2172}'],
    ['backpack', 400, '{"code":"INVALID_CLIENT_REQUEST","message":"Invalid X-API-Key header"}'],
    ['bequant', 401, '{"error":{"code":1002,"message":"Authorization is required or has been failed","description":"unknown api_key"}}'],
    ['bigone', 401, '{"code":40004,"message":"invalid jwt"}'],
    ['binance', 400, '{"code":-2008,"msg":"Invalid Api-Key ID."}'],
    ['binanceus', 401, '{"code":-2015,"msg":"Invalid API-key, IP, or permissions for action."}'],
    ['bingx', 200, '{"code":100413,"msg":"Incorrect apiKey, please check your valid api key in https://bingx.com/en/account/api","timestamp":1797199225098}'],
    ['bitbank', 200, '{"success":0,"data":{"code":20001}}'],
    ['bitbns', 403, '{"data":null,"status":0,"error":"invalid api key","code":401}'],
    ['bitflyer', 401, '{"status":-500,"error_message":"Key not found","data":null}'],
    ['bitget', 400, '{"code":"40037","msg":"Apikey does not exist","requestTime":1797199231414,"data":null}'],
    ['bithumb', 401, '{"error":{"name":"invalid_access_key"}}'],
    ['bitopro', 401, '{"error":"Invalid api key"}'],
    ['bitrue', 401, '{"code":-1022,"msg":"No login","data":null}'],
    ['bitso', 401, '{"error":{"code":"0201","details":[],"errorData":null,"message":"Invalid Nonce or Invalid Credentials"},"success":false}'],
    ['bitstamp', 403, '{"status":"error","reason":"Wrong API key format","code":"API0011"}'],
    ['bitteam', 401, '{"ok":false,"code":401000,"data":{},"message":"Bad username or password"}'],
    ['bittrade', 200, '{"status":"error","err-code":"api-signature-not-valid","err-msg":"Signature not valid: Incorrect Access key [Access key错误]","data":null}'],
    ['bitvavo', 403, '{"errorCode":301,"error":"API Key must be of length 64."}'],
    ['blofin', 200, '{"code":"152401","msg":"Access key does not exist"}'],
    ['btcbox', 200, '{"result":false,"code":"100"}'],
    ['btcmarkets', 401, '{"code":"InvalidAPIKey","message":"invalid api key"}'],
    ['btse', 401, '{"code":10002,"msg":"Unauthorized: api header is invalid","time":1797775759028,"data":null,"success":false}'],
    ['bybit', 200, '{"retCode":10003,"retMsg":"API key is invalid.","result":{},"retExtInfo":{},"time":1797199234022}'],
    ['cex', 401, '{"error":"key not passed or incorrect"}'],
    ['coincheck', 401, '{"success":false,"error":"invalid authentication"}'],
    ['coinmate', 200, '{"error":true,"errorMessage":"Access denied.","data":null}'],
    ['coinsph', 200, '{"code":-2018,"msg":"API-key does not exist."}'],
    ['coinspot', 401, '{"status":"error","message":"invalid key/secret"}'],
    ['cryptocom', 401, '{"code":40101,"message":"Authentication failure"}'],
    ['delta', 401, '{"error":{"code":"invalid_api_key"},"success":false}'],
    ['deribit', 400, '{"jsonrpc":"2.0","error":{"code":13004,"message":"invalid_credentials"},"testnet":false,"usIn":1797199241640420,"usOut":1797199241640915,"usDiff":495}'],
    ['deepcoin', 401, '{"code":"50113","msg":"Invalid DC-ACCESS-KEY"}'],
    ['digifinex', 200, '{"code":10002}'],
    ['fmfwio', 401, '{"error":{"code":1002,"message":"Authorization is required or has been failed","description":"unknown api_key"}}'],
    ['foxbit', 401, '{"error":{"message":"Invalid access key.","code":2003,"details":["Access key missing, invalid or not found."]}}'],
    ['gate', 401, '{"label":"INVALID_KEY","message":"Invalid key provided"}'],
    ['gateeu', 401, '{"label":"INVALID_KEY","message":"Invalid key provided"}'],
    ['hashkey', 400, '{"code":"-1002","msg":"Unauthorized operation"}'],
    ['hitbtc', 401, '{"error":{"code":1002,"message":"Authorization is required or has been failed","description":"unknown api_key"}}'],
    ['hollaex', 401, '{"message":"Access denied: Access Denied: Invalid API Key"}'],
    ['htx', 200, '{"status":"error","err-code":"api-signature-not-valid","err-msg":"Signature not valid: Incorrect Access key [Access key错误]","data":null}'],
    ['independentreserve', 401, '{"ErrorCode":"AccessDenied","Message":"ApiKey has invalid value"}'],
    ['indodax', 200, '{"success":0,"error":"Invalid credentials. API not found or session has expired.","error_code":"invalid_credentials"}'],
    ['kraken', 200, '{"error":["EAPI:Invalid key"]}'],
    ['krakenfutures', 200, '{"result":"error","error":"authenticationError","serverTime":"2026-12-13T22:00:51.481Z"}'],
    ['kucoinfutures', 401, '{"code":"400003","msg":"The API key does not exist or site mismatch."}'],
    ['lbank', 200, '{"result":"false","msg":"Secret key non-existent","error_code":10005,"ts":1797199259467}'],
    ['mexc', 400, '{"code":10072,"msg":"Api key info invalid"}'],
    ['myokx', 401, '{"msg":"Invalid OK-ACCESS-KEY","code":"50111"}'],
    ['okx', 401, '{"msg":"Invalid OK-ACCESS-KEY","code":"50111"}'],
    ['okxus', 401, '{"msg":"Invalid OK-ACCESS-KEY","code":"50111"}'],
    ['p2b', 401, '{"success":false,"errorCode":1010,"message":"This action is unauthorized.","result":[]}'],
    ['phemex', 401, '{"code":"401","msg":"401 Failed to load API KEY."}'],
    ['poloniex', 400, '{"message":"Invalid Apikey or Signature","code":400}'],
    ['revolutx', 401, '{"message":"Unable to resolve API key","error_id":"34529f70-242c-420a-b57e-d7e70d87a381","timestamp":1797764015674}'],
    ['tokocrypto', 200, '{"code":3700,"msg":"Invalid API-key","timestamp":1797199262623}'],
    ['toobit', 400, '{"code":-1107,"msg":"The accessKey is missing from the request header or parameters, or the accessKey is not in the correct format."}'],
    ['upbit', 401, '{"error":{"name":"invalid_access_key"}}'],
    ['weex', 401, '{"code":-1044,"msg":"Invalid ACCESS_KEY."}'],
    ['whitebit', 401, '{"code":0,"errors":{},"message":"This action is unauthorized."}'],
    ['woo', 401, '{"code":-1002,"message":"The request is unauthorized. [API_KEY_INVALID]"}'],
    ['xt', 200, '{"rc":1,"mc":"AUTH_101","ma":[],"result":null}'],
    ['zaif', 200, '{"success":0,"error":"no data found for the key"}'],
];

/** ccxt as it is, not a stand-in: one that overlooks a refusal gives an empty balance, and the wallet would say
 *  "Connected" of keys the exchange turned down (Kraken in ccxt 4.5.93–4.5.97). */
describe("an exchange's refusal of the keys", () => {
    it.each(REFUSALS)('is an error for ccxt: %s', async (exchange, status, body) => {
        const instance = new (ccxt as any)[exchange]({apiKey: 'k', secret: 's', password: 'p'});
        instance.fetchImplementation = async () =>
            new Response(body, {status, headers: {'content-type': 'application/json'}});
        await expect(instance.fetch('https://exchange.test/balance')).rejects.toBeInstanceOf(ccxt.BaseError);
    });
});

it('an exchange saved under a name ccxt dropped is still found', () => {
    for (const saved of ['coinbaseadvanced', 'gateio', 'huobi']) {
        expect(ccxt.exchanges).not.toContain(saved);
        expect(ccxt.exchanges).toContain(ccxtName(saved));
    }
    expect(ccxtName('kraken')).toBe('kraken');
    expect(ccxtName('constructor')).toBe('constructor');
});
