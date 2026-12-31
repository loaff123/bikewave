# How much retiming buys another second?

Copenhagen's [Cycle-Friendly Infrastructure, §3.3.4, p. 69](https://kk.sites.itera.dk/apps/kk_pub2/pdf/2947_ac6e083026df.pdf#page=69) discusses two-way progression at 15–25 km/h. [Cycle Superhighways](https://supercykelstier.dk/concept/design-and-build/intersections/) discusses variation in cycling speed. The FHWA manual explains [shared clock coordination](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter6.htm) and [why bandwidth alone cannot establish traffic performance](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm). These references motivate the exercise. The route and timings are fictional. A design-speed range does not imply a requirement to cover every possible speed sequence. That stronger assumption is a stress test here.

## Architecture and argument

The pure ES module in core.mjs serves the CLI and the browser. A profile gives cumulative minimum and maximum travel times L and H at each signal, separately from each origin. For a departure window [t, t+w), attainable arrivals fill [t+L, t+H+w). The bound assumes each leg may vary independently within its interval. At the origin L and H are zero. Since every green is shorter than the common cycle C, the whole envelope must fit in a single green copy.

For a green starting at phase o with length g and a signed adjustment d, define x = (t+L−o) mod C and a = g−(H−L)−w. If a is negative the band is impossible. Otherwise d must fall in the closed circular arc [x−a, x]. The other direction contributes [y−b, y]. Intersect the two ordinary intervals and also intersect after moving the interval with the earlier right endpoint up by C. No other relative copy can overlap since both spans are less than C. In each intersection the upper endpoint lies in [0,C). Choose zero if available, otherwise the nearer of the low endpoint and the high endpoint shifted down by C. Prefer a negative shift on a tie. If that minimum magnitude exceeds the signal cap, no allowed shift works there.

For fixed phases and width, costs separate by signal. Summing the local minima therefore gives the least possible cost. The solver enumerates phase pairs lexicographically, visiting the most constrained signals early and pruning when even a partial cost equals the incumbent. Costs cannot decrease with width. The first infeasible width ends the sweep. Integer inputs and shifts give integer endpoints to every intersection of translated greens, so whole-second phases and widths suffice even for continuous departures. Complexity is O(n C³) time and O(n C) storage including the frontier. Width zero always costs zero. The solver makes no claim about disconnected windows combined.

The interface caches this frontier when the budget changes. An independent phase scan in audit finds the longest individual windows for a specified vector. inspect recomputes actual arrival and green copies and checks containment. CSV uses these intervals, with blank endpoints for a direction lacking a window. The manual form additionally rejects budget violations. The speed conversion uses floor(3.6 × metres / maximum speed) and ceil(3.6 × metres / minimum speed) per leg. Outward rounding can conservatively lose usable time. Adjacent ribbons illustrate bounds at signals, without modelling continuous motion between them.

## Gates and measurements

All checks use ordinary CPU. [Unit tests](test.mjs) include 1,687,336 comparisons of circular intersections with direct enumeration of signed shifts, exhaustive through C = 24 and another 100,000 seeded trials through C = 150. They also test red gaps between two green endpoints, wraps, invalid input, cycle translations, speed rounding, manual checks and CLI output.

The [Python reference](reference.py) enumerates offset vectors and intersects sets of valid one-second departure slots. It scans wrapped runs and checks every frontier row, including cost, tie order and budget selection. Required at least 350 cases, zero disagreements and six detected corruptions. [Measured](evidence/reference.json) 512 generated cases (seed 69066) and six fixtures, 1,392 rows, 77 impossible cases and ten rejected corruptions. Exhaustive offset enumeration is limited to small products. The large fixed-offset fixture tests indexing.

[Comparison harness](benchmark.mjs) and [raw results](evidence/benchmark.json) use 240 seeds starting at 20261231, deterministic LCG streams, cycles of 60–120 seconds and 2–10 signals. There are 72 planted corridors, 48 with reduced budgets and 24 each with full budgets, unaligned greens, fixed budgets of zero, cost ties or impossible variation. Planting creates deliberately favourable structure. No real-world distribution is inferred. All methods get the same corridor, shift limits and budget. Each has a 5 CPU-second per-case gate. The process peak must stay under 384 MiB. Invalid witnesses, width regressions or greater cost at equal width fail the run. Independent containment checks and final phase scans happen outside method timing.

| Method | Mean width, s | Positive / 240 | Narrower than exact | Equal width | CPU ms, 240 cases |
|---|---:|---:|---:|---:|---:|
| Full interval frontier | 6.5625 | 184 | 0 | 240 | 212.712 |
| Existing offsets | 2.6625 | 120 | 167 | 73 | 4.584 |
| Best single-signal move until stalled | 5.0583 | 164 | 96 | 144 | 392.837 |
| Optimise at rounded midpoints | 4.9833 | 175 | 122 | 118 | 259.398 |

All baselines reselect departure phases with the full uncertainty after selecting offsets. The local search starts at zero and checks every affordable replacement at one signal per step. The midpoint variant runs the same exact solver on point travel times. At seed 20261262 the existing, local, midpoint and exact widths were 0, 2, 2 and 10 seconds. The JSON retains inputs and winners for representative losses where both widths were positive. On 56 cases even the exact solution had zero common width. Leaving offsets alone was much faster.

| Stress seed | Signals | Cycle | Budget | Exact width | Exact CPU ms |
|---|---:|---:|---:|---:|---:|
| 31000000 | 24 | 150 | 92 | 7 | 3.355 |
| 31000001 | 24 | 150 | 194 | 81 | 32.311 |
| 31000002 | 24 | 150 | 1800 | 74 | 178.266 |

One Linux x86-64 run on an AMD EPYC 9V74 with a single CPU affinity, Node 24.22.3. Peak process RSS 49,024 KiB. Maximum measured CPU time for any method was 813.783 ms. The timing gate checks elapsed CPU after each call. Load, runtime warm-up and garbage collection affect timings. The browser runs synchronously and may pause for wide greens.

[Browser log](evidence/browser.txt) covers the default, no-band and editor states at 320, 390, 768 and 1366 CSS pixels. Twelve automated WCAG A/AA scans, direct contrast checks for indeterminate nodes, keyboard and touch-sized layouts, JSON editing, bounds, manual offsets, speed conversion, downloads, console, assets and reload are checked. Physical phones, screen readers and field traffic are untested.

## Reproduce

Use runtime.lock. From a fresh source directory run the following under Bash. Pick another allowed core if CPU 0 is unavailable. release.py expects a clean tree if Git is present.

```sh
set -eo pipefail
node --test test.mjs
node cli.mjs demo | cmp - evidence/demo.json
python3 -B reference.py | cmp - evidence/reference.json
taskset -c 0 node benchmark.mjs > ../rerun.json
python3 -B - <<'PY'
import json
def outcomes(path):
    with open(path) as f:
        d=json.load(f)
    rows=d['rows']+d['stress']
    return [r[:5]+[m[:2] for m in r[5:]] for r in rows],d['examples']
assert outcomes('../rerun.json')==outcomes('evidence/benchmark.json')
PY
python3 -B release.py ../dist
```

Optional browser replay with Chromium on PATH as chromium, using a fresh directory for tools.

```sh
python3 -m venv ../qa-env
../qa-env/bin/python -m pip install -r requirements.txt
mkdir ../qa-js
cp qa/package*.json ../qa-js/
npm ci --prefix ../qa-js --ignore-scripts --no-audit --no-fund
../qa-env/bin/python -B browser.py ../shots --axe ../qa-js/node_modules/axe-core/axe.min.js
```

The MIT distribution contains original source, fictional fixtures and measurements. No third-party assets or runtime libraries ship on the site. Test dependencies only are Playwright (Apache-2.0), greenlet (MIT and PSF-2.0), pyee (MIT), typing_extensions (PSF-2.0) and axe-core (MPL-2.0). Reference wheel checksums are in qa/wheels.sha256.
