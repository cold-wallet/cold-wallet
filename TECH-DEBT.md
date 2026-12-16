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

### Futures without what isolated positions gain or lose: Toobit, HashKey

Their futures are read as the balance with what cross positions gain or lose (`crossUnRealizedPnl` of
`/api/v1/futures/balance`, see `crossFutures` in `src/core/integrations/ccxt/exchangeAccounts.ts`): the answer has no
field for isolated positions.

- **When it shows:** an isolated position is open.
- **What happens:** the futures row is the balance without what that position gains or loses.
- **Why it is left:** that is in their positions (`/api/v1/futures/positions`), one more request at every refresh for
  every user of theirs. Toobit's gives all positions at once, but what it answers to one who never opened futures isn't
  known without a key; HashKey's asks for one market at a time (so ccxt has it).
- **To change it:** with a Toobit key at hand, read the balance with what all its positions gain or lose instead of the
  cross ones only.

### MEXC futures: whether the trial bonus is in it

MEXC's futures are read as their `equity`. The answer has a trial `bonus` apart, and MEXC doesn't say whether `equity`
has it in it.

- **When it shows:** a trial bonus in the futures account.
- **What happens:** if `equity` has it, the bonus, which no one can take out, counts as money (WhiteBIT's is left out
  for that reason).
- **Why it is left:** taking it away where `equity` doesn't have it would show less than there is.
- **To change it:** with a MEXC account that has a bonus, compare `equity` with what the site shows, and take the bonus
  away if it is in it.

### HTX futures: isolated positions

HTX's USDT futures are read as `equity` of each coin (`/v5/account/balance`). The answer has `isolated_equity` and
`isolated_profit_unreal` apart, and HTX doesn't say whether `equity` has them in it.

- **When it shows:** an isolated position is open.
- **What happens:** if `equity` doesn't have it, the futures row is short of what is in isolated positions.
- **Why it is left:** adding them where `equity` has them would count them twice.
- **To change it:** with an HTX account with an isolated position, compare `equity` with what the site shows.

### Gate: the main balance of a unified account of now

ccxt finds a unified Gate account only of the older kind (by its keys' `mode`), and reads one of now as a classic one:
its main balance from the spot account. Futures and margin aren't read apart beside such an account (the app asks the
account's own mode for that).

- **When it shows:** an account unified in Gate's mode of now.
- **What happens:** the main balance may not be all of the unified account.
- **Why it is left:** it was so before; reading it from the unified account changes the balance every such user has,
  and Gate's answers can't be checked without a key.
- **To change it:** with such an account at hand, have ccxt read it as unified where its own mode says so.
- **Earn beside it:** Simple Earn is read beside a unified account too. Where Earn is used as its margin
  (`use_funding`), Gate tells its amount in its own `funding` field and gives `available` as principal and what is
  borrowed, so it shouldn't be in the main balance; it doesn't say so outright. With such an account, compare the main
  balance and the Earn row with what the site shows.

### KuCoin futures: one coin's answer fails the account

KuCoin's futures are asked once per coin they are margined in: USDT, USDC and bitcoin (`/api/v1/account-overview`,
see `kucoinFutures` in `src/core/integrations/ccxt/exchangeAccounts.ts`). Any one of them failing fails the Futures
account.

- **When it shows:** if KuCoin answers with an error for a coin the user has no futures in. Whether it does, or
  answers with zeros, it doesn't say.
- **What happens:** the Futures account is not read at any refresh. Its rows are kept and the amounts stay right; the
  tooltip says it couldn't be read. (Where futures were never opened at all and no rows of them are here, it is said
  only on KuCoin's own button.)
- **Why it is left:** without the code of that answer, taking a coin's error for "none of it" would also take a real
  failure for it, and remove rows.
- **To change it:** with a KuCoin key whose futures are in USDT only, look at what the overview of USDC answers (the
  dev-site account probe has no KuCoin questions yet). If it is an error with a code of its own, take that code for one
  coin as none of it, as `101030` is for margin.

### Bitstamp: earning not read

Bitstamp's Earn (staking and lending, `/api/v2/earn/subscriptions/`) is not read.

- **When it shows:** coins are in Bitstamp's Earn.
- **What happens:** if Bitstamp takes them out of the balance, they are missing from the wallet.
- **Why it is left:** some of its staking is opted into with the coins left in the balance (its ALGO staking was so),
  some may take them out; read beside the balance, those left in it would count twice. Its documentation doesn't say
  which is which.
- **To change it:** with a Bitstamp account with coins in Earn, compare `account_balances` with `earn/subscriptions`
  for the same coin.

### Gate and KuCoin: earning other than the simple kind

Gate's Simple Earn and KuCoin's savings and staking are read. Gate's fixed-term lending, dual investment, on-chain
staking and structured products, and KuCoin's dual investment, are not.

- **When it shows:** coins are in one of those.
- **What happens:** they are missing from the wallet.
- **Why it is left:**
  - Gate: which of its orders' statuses still hold coins isn't documented, and on-chain staking gives a coin of its own
    for some kinds (which is in the balance) and not for others.
  - KuCoin's dual investment needs a permission of its own on the keys.
- **To change it:** with an account with coins in them, see which answers list them while they are held.

### Bitfinex margin: what open positions gain or lose

Bitfinex's margin wallet is read as its balance (`fetchBalance({type: 'margin'})` in ccxt).

- **When it shows:** a margin position is open.
- **What happens:** the margin row is the collateral, without what the position gains or loses.
- **Why it is left:** Bitfinex tells that as one sum for the wallet (`/auth/r/info/margin`), or per position without
  saying in which coin.
- **To change it:** with an open position, see in which coin `/auth/r/positions` gives its profit.

### Crypto.com staking: what waits to be staked or unstaked

Crypto.com's on-chain staking is read as `staked_quantity` of each position.

- **When it shows:** coins are on their way into or out of staking.
- **What happens:** if they are in neither the balance nor `staked_quantity`, they are missing until they arrive.
- **Why it is left:** whether `staked_quantity` holds them isn't documented; adding them where it does would count them
  twice.
- **To change it:** while staking or unstaking, compare `user-balance` and the staking position with what the site shows.
