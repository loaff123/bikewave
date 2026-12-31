// Run with taskset -c 0 node benchmark.mjs. Baselines score independently. All final plans are cross-checked with audit.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { solve, audit } from './core.mjs'

const wrap = (x, cycle) => ((x % cycle) + cycle) % cycle
const costOf = (shifts) => shifts.reduce((sum, x) => sum + Math.abs(x), 0)
const groups = [
  'planted',
  'planted',
  'planted',
  'tight',
  'tight',
  'free',
  'unaligned',
  'fixed',
  'tie',
  'impossible',
]

// Each case has its own deterministic stream. Plant a feasible band by first
// choosing offsets that align the two arrival envelopes, then perturbing them.
// The perturbations respect local caps but can exceed the shared budget.
function generate(seed, group) {
  let state = Math.imul(2654435761, seed) >>> 0
  function draw(a, b) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return a + Math.floor((state / 2 ** 32) * (b - a + 1))
  }
  const stress = group.startsWith('stress')
  const cycle = stress ? 150 : [60, 72, 90, 96, 120][draw(0, 4)]
  const n = stress ? 24 : group === 'tie' ? 2 : draw(3, 10)
  const legs = Array.from({ length: n - 1 }, () => {
    const metres = draw(120, 390)
    const forward = Math.round(metres / 5.5)
    const reverse = forward + draw(-3, 3)
    const a = group === 'tie' ? 0 : draw(0, stress ? 1 : 2)
    const b = group === 'tie' ? 0 : draw(0, stress ? 1 : 2)
    return [metres, forward - a, forward + a, reverse - b, reverse + b]
  })
  const start = [draw(0, cycle - 1), draw(0, cycle - 1)]
  const width = draw(4, 12)
  const shifts = []
  const signals = Array.from({ length: n }, (_, i) => {
    const cap = group === 'tie' ? 1 : group === 'stress-full' ? 75 : stress ? 15 : draw(0, 12)
    const shift = group === 'tie' ? i : draw(-cap, cap)
    shifts.push(shift)
    function green(d) {
      const path = d ? legs.slice(i) : legs.slice(0, i)
      const lo = path.reduce((s, leg) => s + leg[1 + 2 * d], 0)
      const hi = path.reduce((s, leg) => s + leg[2 + 2 * d], 0)
      const before = group === 'tie' ? 0 : draw(0, 9)
      const after = group === 'tie' ? 0 : draw(0, 9)
      const phase = wrap(start[d] + lo - before - shift, cycle)
      if (group === 'unaligned') return [draw(0, cycle - 1), draw(15, 40)]
      if (group === 'stress-full') return [draw(0, cycle - 1), 149]
      if (group === 'stress-wide') return [phase, draw(100, 130)]
      return [phase, Math.min(cycle - 1, hi - lo + width + before + after)]
    }
    return ['S' + (i + 1), ...green(0), ...green(1), cap]
  })
  if (group === 'impossible') {
    // The first link alone spreads forward arrivals over an entire green.
    legs[0][2] = legs[0][1] + 2 * Math.ceil(signals[1][2] / 2)
  }
  let budget = costOf(shifts)
  if (group === 'tight' || group === 'stress-tight') budget = Math.floor(budget / 2)
  if (group === 'fixed') budget = 0
  if (group === 'free' || group === 'stress-full')
    budget = signals.reduce((a, row) => a + row[5], 0)
  return { cycle, budget, signals, legs }
}

// For fixed offsets try every integer departure phase in each direction.
// Each signal limits width by the remaining green minus accumulated spread.
function scorer({ signals, legs, cycle }) {
  const paths = [0, 1].map((d) => {
    let lo = 0,
      hi = 0
    return signals.map((_, j) => {
      const i = d ? signals.length - 1 - j : j
      if (j) {
        const leg = legs[d ? i : i - 1]
        lo += leg[1 + 2 * d]
        hi += leg[2 + 2 * d]
      }
      return [i, lo - signals[i][1 + 2 * d], signals[i][2 + 2 * d] - (hi - lo)]
    })
  })
  return (shifts) => {
    const starts = []
    let width = cycle
    for (const path of paths) {
      let max = 0,
        start = null
      for (let t = 0; t < cycle && max < width; t++) {
        let w = width
        for (const [i, offset, room] of path) {
          w = Math.min(w, room - wrap(t + offset - shifts[i], cycle))
          if (w <= max) break
        }
        if (w > max) {
          max = w
          start = t
        }
      }
      starts.push(start)
      width = max
    }
    return { width, starts: width ? starts : null, shifts: shifts.slice(), cost: costOf(shifts) }
  }
}

const better = (x, y) => x.width > y.width || (x.width === y.width && x.cost < y.cost)

// Steepest improvement from zero. Exhaust every affordable change to one
// signal. Equal objective values keep the first candidate in index/shift order.
function coordinate(p) {
  const score = scorer(p)
  let current = score(p.signals.map(() => 0))
  for (;;) {
    let winner = current
    const trial = current.shifts.slice()
    for (let i = 0; i < trial.length; i++) {
      const old = trial[i]
      const limit = Math.min(p.signals[i][5], p.budget - current.cost + Math.abs(old))
      for (let value = -limit; value <= limit; value++) {
        if (value === old) continue
        trial[i] = value || 0
        const candidate = score(trial)
        if (better(candidate, winner)) winner = candidate
      }
      trial[i] = old
    }
    if (winner === current) return current
    current = winner
  }
}

// Independent witness check: derive the possible cycle-copy indices directly
// from the two endpoint inequalities. Equality on the right is admissible.
function check(p, { width, cost, starts, shifts }, budget) {
  assert(Number.isInteger(width) && width >= 0 && width < p.cycle)
  assert.equal(shifts.length, p.signals.length)
  shifts.forEach((v, i) => assert(Number.isInteger(v) && Math.abs(v) <= p.signals[i][5]))
  assert.equal(cost, costOf(shifts))
  assert(cost <= budget)
  if (!width) return assert.equal(starts, null)
  assert.equal(starts.length, 2)
  for (const d of [0, 1]) {
    assert(Number.isInteger(starts[d]) && starts[d] >= 0 && starts[d] < p.cycle)
    let first = starts[d],
      end = first + width
    for (let i = d ? shifts.length - 1 : 0; i >= 0 && i < shifts.length; i += d ? -1 : 1) {
      const green = p.signals[i][1 + d * 2] + shifts[i]
      const close = green + p.signals[i][2 + d * 2]
      assert(Math.ceil((end - close) / p.cycle) <= Math.floor((first - green) / p.cycle))
      const leg = p.legs[d ? i - 1 : i]
      if (leg) {
        first += leg[1 + d * 2]
        end += leg[2 + d * 2]
      }
    }
  }
}

function checkSolve(p, { best, frontier }) {
  let affordable
  let previous = 0
  for (const [width, point] of frontier.entries()) {
    assert.equal(point.width, width)
    check(p, point, Infinity)
    assert(point.cost >= previous)
    previous = point.cost
    if (point.cost <= p.budget) affordable = point
  }
  assert.equal(frontier[0].cost, 0)
  assert.deepEqual(best, affordable)
  assert.equal(scorer(p)(best.shifts).width, best.width)
}

function midpoint(p) {
  return {
    ...p,
    legs: p.legs.map(([m, a, b, c, d]) => {
      const f = Math.round((a + b) / 2),
        r = Math.round((c + d) / 2)
      return [m, f, f, r, r]
    }),
  }
}

const methods = {
  exact: (p) => solve(p),
  unchanged: (p) => ({ best: scorer(p)(p.signals.map(() => 0)) }),
  coordinate: (p) => ({ best: coordinate(p) }),
  midpoint: (p) => {
    const nominal = midpoint(p)
    const result = solve(nominal)
    // Allow independent phase reselection at the original uncertainty.
    return { best: scorer(p)(result.best.shifts), nominal, result }
  },
}
const report = {
  node: process.version,
  count: 240,
  methods: Object.keys(methods),
  columns: ['seed', 'group', 'cycle', 'n', 'budget', ...Object.keys(methods)],
  methodColumns: ['width', 'cost', 'cpuUs', 'wallUs'],
  stats: {},
  rows: [],
  stress: [],
  examples: {},
}
const data = []
function run(seed, group, stress) {
  const p = generate(seed, group)
  const row = [seed, group, p.cycle, p.signals.length, p.budget]
  const winners = {}
  let raw
  try {
    for (const [method, runMethod] of Object.entries(methods)) {
      const start = performance.now()
      const cpu = process.cpuUsage()
      raw = runMethod(p)
      const { user, system } = process.cpuUsage(cpu)
      const elapsed = Math.round(1000 * (performance.now() - start))
      assert(user + system < 5e6, method + ' CPU limit')
      const { best } = raw
      winners[method] = best
      if (method === 'exact') checkSolve(p, raw)
      if (method === 'midpoint') checkSolve(raw.nominal, raw.result)
      check(p, best, p.budget)
      const audited = audit(p, best.shifts)
      assert.equal(best.cost, audited.cost)
      assert.equal(best.width, Math.min(...audited.widths))
      assert(!better(best, winners.exact), method + ' beats exact')
      row.push([best.width, best.cost, user + system, elapsed])
    }
    if (group === 'impossible') assert.equal(winners.exact.width, 0)
    if (group === 'tie') assert.equal(winners.exact.cost, 1)
    if (group === 'fixed') assert.equal(winners.exact.width, winners.unchanged.width)
    if (stress) report.stress.push(row)
    else {
      report.rows.push(row)
      data.push({ seed, group, p, winners })
    }
  } catch (error) {
    console.error(JSON.stringify({ seed, group, p, winners, raw, row }))
    throw error
  }
}

for (let i = 0; i < report.count; i++) run(20261231 + i, groups[i % groups.length], false)
for (const [i, group] of ['stress-tight', 'stress-wide', 'stress-full'].entries())
  run(31000000 + i, group, true)

for (const [i, method] of report.methods.entries()) {
  const all = [...report.rows, ...report.stress].map((row) => row[i + 5])
  const values = data.map((e) => e.winners[method])
  const gaps = data.map(({ winners: w }) => w.exact.width - w[method].width)
  const losses = data.filter(
    ({ winners: w }) => w.exact.width > w[method].width && w[method].width > 0,
  )
  const total = values.reduce((sum, x) => sum + x.width, 0)
  report.stats[method] = {
    widthSum: total,
    meanWidth: total / report.count,
    positive: values.filter((x) => x.width > 0).length,
    widthLosses: gaps.filter((g) => g > 0).length,
    positiveWidthLosses: losses.length,
    costLossesAtEqualWidth: data.filter(
      ({ winners: w }) => w.exact.width === w[method].width && w.exact.cost < w[method].cost,
    ).length,
    maxWidthGap: Math.max(...gaps),
    maxCpuUsIncludingStress: Math.max(...all.map((v) => v[2])),
    maxWallUsIncludingStress: Math.max(...all.map((v) => v[3])),
  }
  if (method !== 'exact') {
    assert(losses.length > 0)
    const gap = ({ winners: w }) => w.exact.width - w[method].width
    report.examples[method] = losses.sort((a, b) => gap(b) - gap(a))[0]
  }
}
report.maxRssKiB = process.resourceUsage().maxRSS
assert(report.maxRssKiB < 384 * 1024)
console.log(JSON.stringify(report))
