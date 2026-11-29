# Token Radar — radar-2

Entry for make.fun's "Build the best token launch radar" (token-radar-01).

## Model (radar-2)

Implied value is computed from the sealed DefiLlama snapshot only:

```
multiple   = median market-cap / TVL of the live-token protocols in the same
             category (>= 3 of them, else the global median), clamped [0.05, 1.5]
implied    = round( tvl_usd x multiple
                    x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
                    x (0.6 + min(age_days, 1095) / 1095 x 0.4) )
```

The multiple is calibrated from the snapshot itself (119 live-token comparables,
global median 0.246x): lending ~0.13x, dexes ~0.34x, bridges ~1x. No protocol
name is special-cased. Unknown ages use the median known age of the pre-token
protocols (516 days). The board covers all 40 watchlist slugs plus every
rankable pre-token protocol below the $50M floor (186 more), 226 rows total.

## Run

```
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/`
and `out/dossier.json`. Screenshots are taken with `node ../shot.mjs`
(Playwright Chromium, 1280x800): 1-board, 2-detail, 3-filtered.
`node ../check.mjs` replicates the sealed scorer's seven checks locally.

## Status

Built locally by Lux on 2026-11-29. Not yet submitted: submission needs a
public GitHub repository (repo_url + commit_sha are required deliverables),
which needs the user's GitHub account.
