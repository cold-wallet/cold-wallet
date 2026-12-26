// components/dialogs/useStocksList.ts — the stocks and funds the search of Add asset looks through: asked for as it opens, and
// again a while after they couldn't be had, for as long as it is open.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StocksOffered } from '../coldWallet/useHeldStocks';
import { stockChoices } from '../../utils/searchAssets';

export const STOCKS_RETRY_MS = 20_000;

export default function useStocksList(offered: StocksOffered | undefined, wanted: boolean) {
  const load = useRef(offered?.load);
  load.current = offered?.load;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    let retry: ReturnType<typeof setTimeout> | undefined, gone = false;
    const ask = async () => {
      const there = await load.current?.();
      if (gone || there === undefined) return;
      setFailed(!there);
      if (!there) retry = setTimeout(() => void ask(), STOCKS_RETRY_MS);
    };
    void ask();
    return () => { gone = true; clearTimeout(retry); };
  }, [wanted]);
  const list = offered?.list;
  const choices = useMemo(() => stockChoices(list), [list]);
  /** why there is none to search; null: there is */
  const missing = !offered || list?.length ? null : failed ? 'failed' as const : 'loading' as const;
  return { choices, missing };
}
