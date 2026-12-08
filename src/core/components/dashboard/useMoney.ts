// components/dashboard/useMoney.ts — how the dashboard's sums are shown (see ui/money): the dashboard
// provides it, every chart, row and dialog under it reads it. Outside it (tests of one part), in USD.
import {createContext, useContext} from 'react';
import {type Money, usdMoney} from '../../ui/money';

export const MoneyContext = createContext<Money>(usdMoney);

export const useMoney = (): Money => useContext(MoneyContext);
