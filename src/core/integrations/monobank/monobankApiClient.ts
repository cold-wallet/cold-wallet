import axios, {AxiosError, AxiosResponse} from "axios";
import {inTime} from "../answerTime";
import fiatCurrencies from "../../fiatCurrencies";
import MonobankCurrencyResponse from "./MonobankCurrencyResponse";
import MonobankUserDataResponse, {MonobankAccountResponse, MonobankJarResponse} from "./MonobankUserDataResponse";
import MonobankPublicDataResponse from "./MonobankPublicDataResponse";
import ApiResponse from "../../domain/ApiResponse";
import FiatCurrency from "../../fiatCurrencies/FiatCurrency";
import reduceToObject from "../../utils/reduceToObject";
import MonobankUserData from "./MonobankUserData";
import AssetDTO, {fiat} from "../../domain/AssetDTO";

const monobankBaseUrl = 'https://api.monobank.ua';
const urlMonobankRates = monobankBaseUrl + '/bank/currency';
const urlMonobankClientInfo = monobankBaseUrl + '/personal/client-info';


// Monobank reports `balance` as the available amount, which INCLUDES the credit line. The user's
// own money is balance − creditLimit; spending into the credit line makes it negative (valid).
const ownBalance = (account: MonobankAccountResponse) => account.balance - (account.creditLimit || 0);

/** An account or jar that came in the answer but couldn't be read into a holding. */
export interface UnreadMonobankItem {
    /** the id its holding has (see the builders below) */
    id: string;
    /** what the user knows it by */
    name: string;
}

/** What a client-info request gives: the holdings, and what came but couldn't be read. */
export interface MonobankUserInfo {
    data: MonobankUserData;
    unread: UnreadMonobankItem[];
}

/** The answer came, but not in a shape that can be read (see useMonobankLoader: retried quietly). */
export const MONOBANK_UNREADABLE = "Monobank's answer could not be read";

const currencyOf = (code: number): FiatCurrency => {
    const known = fiatCurrencies.getByNumCode(code);
    if (known) return known;
    const message = `unknown currency numCode ${code}`;
    console.error(message);
    return {code: String(code), numCode: String(code), afterDecimalPoint: 2, name: message} as FiatCurrency;
};

/** Minor units of a currency; a few in the table (gold, silver and other metals) have none: 2. */
const scaleOf = (currency: FiatCurrency) => currency.afterDecimalPoint ?? 2;

const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Each account or jar on its own: one that can't be read is reported as unread, and the rest still
 *  load. Otherwise a single odd account would fail the whole answer, and every retry with it. */
function eachOrUnread<T>(items: T[], what: string, describe: (item: T) => UnreadMonobankItem,
                         build: (item: T) => AssetDTO, unread: UnreadMonobankItem[]): AssetDTO[] {
    return items.flatMap(item => {
        try {
            return [build(item)];
        } catch {
            // not the error itself: it carries the card number and the balance
            console.error(`A Monobank ${what} could not be read`);
            unread.push(describe(item));
            return [];
        }
    });
}

const accountId = (account: MonobankAccountResponse) => "monobank_" + account.id;
const jarId = (jar: MonobankJarResponse) => "monobank_jar_" + jar.id;

function extractAssetsFromMonobankAccounts(accounts: MonobankAccountResponse[], unread: UnreadMonobankItem[]) {
    // keep negative (spent into the credit line); drop effective-zero (all-credit) cards
    return eachOrUnread(accounts.filter(account => ownBalance(account) !== 0), 'account',
        account => ({id: accountId(account), name: `Card ${account.maskedPan?.[0] || account.type || account.id}`}),
        account => {
            if (!isAmount(account.balance) || !(account.creditLimit == null || isAmount(account.creditLimit))) {
                throw new Error('balance is not a number');
            }
            const fiatCurrency = currencyOf(account.currencyCode);
            const name = `${fiatCurrency.code} ${account.maskedPan
                ? (account.maskedPan[0] ? (account.maskedPan[0] + " ") : "")
                : ""}${account.type}`;
            return new AssetDTO(
                accountId(account),
                fiatCurrency.code,
                String(ownBalance(account) / 100),
                name,
                scaleOf(fiatCurrency),
                fiat,
                false,
                true,
            )
        }, unread)
}

function extractAssetsFromMonobankJars(jars: MonobankJarResponse[], unread: UnreadMonobankItem[]) {
    // an empty jar isn't shown; a jar can't be in credit, so a balance below zero is no holding either
    return eachOrUnread(jars.filter(jar => !(isAmount(jar.balance) && jar.balance <= 0)), 'jar',
        jar => ({id: jarId(jar), name: `Jar ${jar.title || jar.id}`}),
        jar => {
            if (!isAmount(jar.balance)) throw new Error('balance is not a number');
            const fiatCurrency = currencyOf(jar.currencyCode);
            return new AssetDTO(
                jarId(jar),
                fiatCurrency.code,
                String(jar.balance / 100),
                `${fiatCurrency.code} ${jar.title}`,
                scaleOf(fiatCurrency),
                fiat,
                false,
                true,
            )
        }, unread)
}

/** A request that failed: Monobank's status and words, or (status 0) that no answer came, and whether in time. */
function failureOf<T>(error: unknown): ApiResponse<T> {
    const e = axios.isAxiosError<{ errorDescription?: string }>(error) ? error : null;
    return ApiResponse.fail<T>(
        e?.response?.status ?? 0,
        e?.response ? e.response.data?.errorDescription ?? ''
            // (the network's own failure is said by the loader: only one given up has words of ours)
            : e?.code === AxiosError.ECONNABORTED ? e.message : '',
    );
}

const monobankApiClient = {
    fetchMonobankRatesAndCurrencies: async (): Promise<ApiResponse<MonobankPublicDataResponse | any>> => {
        try {
            const response: AxiosResponse<MonobankCurrencyResponse[]> = await axios.get(urlMonobankRates, inTime());
            if (response.data?.length) {
                const monobankCurrencies: { [index: string]: FiatCurrency } = reduceToObject(
                    response.data, (rate: MonobankCurrencyResponse) => {
                        const currencyA = fiatCurrencies.getByNumCode(rate.currencyCodeA);
                        const currencyB = fiatCurrencies.getByNumCode(rate.currencyCodeB);

                        if (!currencyA || !currencyB) {
                            return []
                        }
                        return [
                            currencyA.code, currencyA,
                            currencyB.code, currencyB,
                        ]
                    })
                return ApiResponse.success(
                    response.status,
                    new MonobankPublicDataResponse(
                        response.data,
                        monobankCurrencies,
                    )
                )
            } else {
                return ApiResponse.fail(
                    0,
                    "empty response",
                )
            }
        } catch (error: any) {
            return failureOf(error)
        }
    },
    getUserInfo: async (token: string): Promise<ApiResponse<MonobankUserInfo>> => {
        try {
            const response: AxiosResponse<MonobankUserDataResponse> = await axios.get(urlMonobankClientInfo, {
                ...inTime(),
                headers: {
                    "X-Token": token,
                }
            });
            const userInfo: MonobankUserDataResponse = response.data
            // a client without jars may get no `jars` at all
            if (userInfo && userInfo.name && Array.isArray(userInfo.accounts)
                && (userInfo.jars == null || Array.isArray(userInfo.jars))) {
                const unread: UnreadMonobankItem[] = [];
                const accounts = extractAssetsFromMonobankAccounts(userInfo.accounts, unread);
                const jars = extractAssetsFromMonobankJars(userInfo.jars ?? [], unread);
                return ApiResponse.success(response.status, {data: {...userInfo, accounts, jars}, unread})
            }
            // not the answer itself: it holds the client's name, cards and IBANs
            console.warn(MONOBANK_UNREADABLE);
            return ApiResponse.fail(0, MONOBANK_UNREADABLE)
        } catch (error: any) {
            if (!axios.isAxiosError(error)) {
                console.error(MONOBANK_UNREADABLE, error instanceof Error ? error.message : '');
                return ApiResponse.fail(0, MONOBANK_UNREADABLE)
            }
            return failureOf(error)
        }
    },
}

export default monobankApiClient;
