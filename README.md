# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gjianwei85-cmd/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gjianwei85-cmd/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar (model radar-2): ranks protocols that record no token yet by what their launch would be worth, computed from the sealed DefiLlama snapshot alone — the multiple is calibrated from the snapshot itself (median market-cap/TVL of live-token protocols in the same category, global median 0.246x over 119 comparables), adjusted by 7-day TVL change and pre-token age. The board covers all 40 watchlist protocols plus 186 early protocols below the $50M floor, 226 rows total, each with a concrete farm plan, and renders as a static dashboard with a board, a detail view per protocol, and filters.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
