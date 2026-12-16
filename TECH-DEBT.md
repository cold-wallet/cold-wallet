# Technical debt

Known limits we chose to leave for now, and why. Each entry says when it shows and what would change it.

Security weaknesses are not tracked here: this repository is public.

## Exchanges

### Bybit: the overview refused after it was read before

Bybit is read through its overview of all accounts (`/v5/asset/asset-overview`, see
`src/core/integrations/ccxt/exchangeAccounts.ts`). Where Bybit refuses it, the accounts are read one by one: the main
account and Funding.

- **When it shows:** keys that could read the overview are later refused it, e.g. a permission was taken from them.
- **What happens:** the rows only the overview has (Earn, trading bots, copy trading, loans…) disappear and the total
  drops. Nothing is counted twice.
- **Why it is left:** keeping those rows as not read, as for any other account that can't be read, needs the
  one-by-one read to name the main account as the overview does ("Unified Trading"), or both rows of the same coins
  would count. The overview's name for a classic account's contract account isn't known without a Bybit account to
  check it with, and a wrong guess would count coins twice, which is worse than rows missing.
- **To change it:** with a Bybit account at hand, name the main account in the one-by-one read as the overview does,
  and keep the rest as not read.
