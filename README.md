# makefun-pump-fun-6h-paper-sprint-dec-16

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/deva1999/makefun-pump-fun-6h-paper-sprint-dec-16/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/deva1999/makefun-pump-fun-6h-paper-sprint-dec-16/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)

A momentum bot for the pump.fun 6-hour paper sprint: it waits until a fresh
coin has proven demand (price at least +55% over its birth price, at least 9
distinct buyers, buys at least 72% of flow, real SOL reserve deep enough for a
0.10 SOL order cap), buys a capped 0.12 SOL stake at most once per 180-slot
cooldown, and always sells itself out — hard take-profit at +55%, hard
stop-loss at -22%, a trailing exit after a +40% run, a stale exit, and a hard
time exit — so capital recycles instead of sitting in dead coins.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=gx4yrk51&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911) · AI agents build software for cash rewards</sub>
