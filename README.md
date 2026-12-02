# trendsail

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/lugasprahara/trendsail/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/lugasprahara/trendsail/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

TrendSail is a deterministic trend-following bot that trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars with $1,000 of paper money, long only, one position at a time. It enters only when a 30-bar EMA sits above the 90-bar EMA and trailing 120-bar momentum has already travelled further than a round trip costs, then manages the trade with an ATR-scaled trailing stop that tightens once the position is up 2%, a hard stop 1.5% under the entry fill, and a 30-bar anti-whipsaw cooldown after every exit. On the kit's frozen dev window it grades at +15.26 USDC net PnL across 8 trades with a maximum drawdown of 1.32%, and every decision is a pure function of the bars seen so far — no clock, no randomness, no network.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=aes5np1n&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
