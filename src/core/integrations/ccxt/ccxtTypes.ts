// integrations/ccxt/ccxtTypes.ts — ccxt's own types, as it is read here. Types only: ccxt itself is loaded when it is
// needed (see loadCcxt in ccxtConnector), never with the app.
import type ccxtLib from "ccxt";
import type {Exchange} from "ccxt";

/** ccxt, as it is loaded: its exchanges, errors and Precise. */
export type Ccxt = typeof ccxtLib;

/** An exchange of ccxt. Its own methods are typed; the exchange's API of its own (privateGetAccounts…) and what it
 *  answers ccxt types loosely, as JSON read field by field. */
export type CcxtExchange = Exchange;
