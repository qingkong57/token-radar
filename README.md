# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qingkong57/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qingkong57/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol in DefiLlama's sealed snapshot by implied launch value, and gives each one a concrete farm plan. The watchlist is the floor: all 40 protocols with at least $50M of TVL and no token on record. The early radar adds every other rankable pre-token protocol below that floor, so the board scores 181 protocols in total. Live-token protocols are set aside with their market caps, and their market-cap-per-TVL is what prices the board: each category's peer multiple is the median of its live peers, shrunk toward the global median and clamped to 0.05x-1.00x, then scaled by 7-day TVL growth, by how long the protocol has run with no token, and by how many chains it already reaches. No protocol name is special-cased; one function scores every row.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=0gceza54&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
