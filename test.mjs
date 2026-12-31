import test from 'node:test'
import assert from 'node:assert/strict'
import { solve, inspect, audit, bySpeed, csv, parse, joint } from './core.mjs'
import { sample, hill, fog } from './presets.mjs'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

test('sample corridor and increasing marginal cost', () => {
  const r = solve(sample)
  assert.deepEqual(r.best, { width: 16, cost: 13, starts: [17, 14], shifts: [0, 5, -3, 5, 0] })
  assert.equal(r.frontier[17].cost, 15)
  assert.deepEqual(r.frontier.at(-1).width, 20)
  assert.deepEqual(audit(sample, [0, 0, 0, 0, 0]).widths, [12, 8])
  assert.deepEqual(inspect(sample, r.best.shifts).widths, [17, 16])
  assert.deepEqual(sample, JSON.parse(readFileSync('example.json')))
})
test('direct circular scan of every pair of short arcs and large random arcs', () => {
  let seed = 63725
  const pick = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  function check(x, y, a, b, c) {
    let d = c
    for (let l = 0; l <= c / 2; l++) {
      if ((x + l) % c <= a && (y + l) % c <= b) {
        d = l === 0 ? 0 : -l
        break
      }
      if ((x + c - l) % c <= a && (y + c - l) % c <= b) {
        d = l
        break
      }
    }
    assert.equal(joint(x, y, a, b, c), d)
  }
  for (let c = 6; c <= 24; c++)
    for (let x = 0; x < c; x++)
      for (let y = 0; y < c; y++)
        for (let a = 0; a < c - 1; a++) for (let b = 0; b < c - 1; b++) check(x, y, a, b, c)
  for (let i = 0; i < 100000; i++) {
    const c = 25 + pick(126)
    check(pick(c), pick(c), pick(c - 1), pick(c - 1), c)
  }
})
test('budget sweep agrees with reported threshold at every second', () => {
  const rows = solve(sample).frontier
  for (let budget = 0; budget <= 43; budget++)
    assert.deepEqual(
      solve({ ...sample, budget }).best,
      rows.findLast((v) => v.cost <= budget),
    )
})
test('common witness can differ from the earliest phase of a longer one-way band', () => {
  const p = {
    cycle: 6,
    budget: 0,
    signals: [
      ['A', 5, 2, 1, 1, 0],
      ['B', 5, 2, 1, 1, 0],
    ],
    legs: [[20, 6, 6, 6, 6]],
  }
  assert.deepEqual(solve(p).best.starts, [0, 1])
  assert.deepEqual(audit(p, [0, 0]).starts, [5, 1])
})
test('elapsed time continues beyond a cycle boundary', () => {
  const info = inspect(hill, solve(hill).best.shifts)
  assert.equal(info.starts[0] + info.widths[0], 72)
  assert.equal(info.rows[0].directions[0].close, 80)
  assert.ok(info.rows.at(-1).directions[0].arrive > 2 * hill.cycle)
})
test('a whole extra cycle per link changes elapsed time only', () => {
  const p = { ...sample, legs: sample.legs.map(([m, ...t]) => [m, ...t.map((x) => x + 80)]) }
  assert.deepEqual(solve(p), solve(sample))
})
test('cannot bridge a red gap even if both endpoints are green', () => {
  const p = {
    cycle: 10,
    budget: 10,
    signals: [
      ['A', 0, 7, 0, 7, 5],
      ['B', 0, 7, 0, 7, 5],
    ],
    legs: [[50, 10, 20, 10, 10]],
  }
  assert.deepEqual(audit(p, [0, 0]).widths, [0, 7])
  assert.equal(solve(p).frontier.length, 1)
  assert.deepEqual(solve(fog).best.starts, null)
})
test('distance conversion rounds each leg outwards', () => {
  assert.deepEqual(bySpeed(sample, 15, 25).legs[0], [210, 30, 51, 30, 51])
  assert.deepEqual(
    [15, 19, 20].map((v) => solve(bySpeed(sample, v, 40 - v)).best.width),
    [0, 13, 22],
  )
  assert.throws(() => bySpeed(sample, 22, 21), /speed/)
  assert.throws(
    () => bySpeed({ ...hill, legs: hill.legs.map((a) => [1, ...a.slice(1)]) }, 10, 30),
    /duration/,
  )
})
test('manual schedules respect local caps and expose total cost for budget checking', () => {
  assert.throws(() => audit(sample, [1, 0, 0, 0, 0]), /shifts/)
  assert.throws(() => inspect(sample, [0, 1, 2]), /shifts/)
  assert.equal(inspect(sample, [0, -10, 12, 12, -9]).cost, 43)
})
test('malformed fields, duplicate labels and precision loss', () => {
  for (const p of [
    { ...sample, cycle: 4 },
    { ...hill, budget: -1 },
    { ...fog, other: 0 },
    { ...sample, legs: [] },
    { ...sample, signals: sample.signals.map((a) => ['A', ...a.slice(1)]) },
    { ...sample, legs: sample.legs.map((a) => [a[0], 5, 4, 2, 3]) },
  ])
    assert.throws(() => solve(p))
  for (const s of ['{"x":1,"x":2}', '{"x":3.00000000000000001}', '1e1'])
    assert.throws(() => parse(s))
})
test('CSV includes both directions and independently computed time bounds', () => {
  const lines = csv(sample, solve(sample).best.shifts).trim().split('\n')
  assert.equal(lines.length, 11)
  assert.equal(lines[2], 'Grove,reverse,80,0,0,4,34,14,16,164,194,164,198,0')
  assert.ok(
    csv(fog, [0, 0, 0])
      .trim()
      .split('\n')
      .every((l) => l.split(',').length === 14),
  )
})
test('CLI stdin, JSON, CSV, exit code and invalid input', () => {
  const run = (input, ...args) =>
    spawnSync(process.execPath, ['cli.mjs', '-', ...args], { encoding: 'utf8', input })
  assert.deepEqual(JSON.parse(run(JSON.stringify(sample)).stdout), solve(sample))
  assert.equal(run(JSON.stringify(sample), '--csv').stdout, csv(sample, solve(sample).best.shifts))
  for (const s of ['{', '{}', '0.01']) {
    const r = run(s)
    assert.equal(r.status, 1)
    assert.equal(r.stdout, '')
  }
})
