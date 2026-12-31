const assert = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const int = (v, l, h) => Number.isInteger(v) && v >= l && v <= h
const mod = (a, c) => ((a % c) + c) % c
const tuple = (a, n) => Array.isArray(a) && a.length === n
export function validate(p) {
  assert(p && Object.keys(p).sort().join(',') === 'budget,cycle,legs,signals', 'fields')
  const { cycle: c, budget, legs, signals } = p
  assert(int(c, 6, 150), 'cycle')
  assert(int(budget, 0, 1800), 'budget')
  assert(
    Array.isArray(signals) && int(signals.length, 2, 24) && tuple(legs, signals.length - 1),
    'length',
  )
  const names = new Set()
  for (const row of signals) {
    assert(tuple(row, 6), 'signal')
    const [name, x, g, y, h, m] = row
    assert(
      typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(name) && !names.has(name),
      'name',
    )
    names.add(name)
    assert(
      int(x, 0, c - 1) &&
        int(y, 0, c - 1) &&
        int(g, 1, c - 1) &&
        int(h, 1, c - 1) &&
        int(m, 0, c >> 1),
      'signal',
    )
  }
  for (const row of legs) {
    assert(tuple(row, 5), 'leg')
    const [m, a, b, x, y] = row
    assert(
      int(m, 1, 5000) && int(a, 1, 900) && int(b, a, 900) && int(x, 1, 900) && int(y, x, 900),
      'leg',
    )
  }
}
export function parse(text) {
  let n = 0
  const p = JSON.parse(text, (_, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) n += Object.keys(v).length
    return v
  })
  const bare = text.replace(/"(?:[^"\\]|\\.)*"/g, '""')
  assert(n === (bare.match(/:/g) || []).length && !/[.eE]/.test(bare), 'integer')
  return p
}
// Each direction gets an earliest arrival delay and a remaining usable green.
export function profiles(p) {
  validate(p)
  const rows = p.signals.map(([name, x, g, y, h, limit]) => ({
    name,
    offset: [x, y],
    length: [g, h],
    limit,
    lo: [0, 0],
    hi: [0, 0],
    room: [g, h],
  }))
  for (const k of [0, 1]) {
    let l = 0,
      h = 0
    for (let j = 0; j < rows.length; j++) {
      const i = k ? rows.length - 1 - j : j,
        r = rows[i]
      r.lo[k] = l
      r.hi[k] = h
      r.room[k] -= h - l
      if (j + 1 < rows.length) {
        const t = p.legs[i - k]
        l += t[1 + k * 2]
        h += t[2 + k * 2]
      }
    }
  }
  return rows
}
export function audit(p, shifts) {
  const rows = profiles(p),
    c = p.cycle
  assert(
    tuple(shifts, rows.length) && rows.every((r, i) => int(shifts[i], -r.limit, r.limit)),
    'shifts',
  )
  const cost = shifts.reduce((s, x) => s + Math.abs(x), 0),
    widths = [0, 0],
    starts = [null, null]
  for (let k = 0; k < 2; k++)
    for (let t = 0; t < c; t++) {
      let w = c
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        w = Math.min(w, r.room[k] - mod(t + r.lo[k] - r.offset[k] - shifts[i], c))
      }
      if (w > widths[k]) {
        widths[k] = w
        starts[k] = t
      }
    }
  return { cost, widths, starts }
}
// For an interval of permissible shifts with high end in [0,C),
// return the signed shift nearest any copy of zero, preferring negative ties.
function nearest(lo, hi, c) {
  if (lo > hi) return c
  if (lo <= 0) return 0
  return lo < c - hi ? lo : hi - c
}
export function joint(x, y, a, b, c) {
  let d = nearest(Math.max(x - a, y - b), Math.min(x, y), c)
  // An overlap across the seam needs only the earlier interval moved up one cycle.
  if (x === y || d === 0) return d
  const e =
    x < y ? nearest(Math.max(x + c - a, y - b), y, c) : nearest(Math.max(x - a, y + c - b), x, c)
  return Math.abs(e) < Math.abs(d) || (Math.abs(e) === Math.abs(d) && e < d) ? e : d
}
export function solve(p) {
  const rows = profiles(p),
    c = p.cycle,
    n = rows.length
  const zero = { width: 0, cost: 0, starts: null, shifts: Array(n).fill(0) }
  const frontier = [zero]
  let best = zero
  const order = rows
    .map((r, i) => {
      const columns = r.lo.map((l, k) =>
        Array.from({ length: c }, (_, t) => mod(t + l - r.offset[k], c)),
      )
      return { i, x: columns[0], y: columns[1], a: r.room[0], b: r.room[1], m: r.limit }
    })
    .sort((r, s) => Math.min(r.a, r.b) + 2 * r.m - Math.min(s.a, s.b) - 2 * s.m)
  const bound = Math.min(...rows.flatMap((r) => r.room))
  const shifts = new Int16Array(n)
  for (let w = 1; w <= bound; w++) {
    let chosen = null,
      low = Infinity
    search: for (let f = 0; f < c; f++)
      for (let r = 0; r < c; r++) {
        let cost = 0
        for (let j = 0; j < n; j++) {
          const q = order[j],
            d = joint(q.x[f], q.y[r], q.a - w, q.b - w, c)
          cost += Math.abs(d)
          if (Math.abs(d) > q.m || cost >= low) break
          shifts[q.i] = d
          if (j === n - 1) {
            low = cost
            chosen = { width: w, cost, starts: [f, r], shifts: Array.from(shifts) }
            if (!cost) break search
          }
        }
      }
    if (!chosen) break
    frontier.push(chosen)
    if (low <= p.budget) best = chosen
  }
  return { frontier, best }
}

// Recompute every interval from the actual offsets. Check an entire window,
// not only its two endpoints (which could fall in different cycles).
export function inspect(p, shifts) {
  const summary = audit(p, shifts)
  const rows = profiles(p).map((r, i) => ({
    name: r.name,
    shift: shifts[i],
    limit: r.limit,
    directions: r.offset.map((offset, k) => {
      const phase = mod(offset + shifts[i], p.cycle)
      if (!summary.widths[k]) return { phase }
      const arrive = summary.starts[k] + r.lo[k]
      const until = summary.starts[k] + r.hi[k] + summary.widths[k]
      const open = arrive - mod(arrive - phase, p.cycle),
        close = open + r.length[k]
      assert(arrive >= open && until <= close, 'window')
      return { phase, arrive, until, open, close, slack: Math.min(arrive - open, close - until) }
    }),
  }))
  return { ...summary, rows }
}
export function csv(p, shifts) {
  const s = inspect(p, shifts)
  const rows = [
    [
      'signal',
      'direction',
      'cycle_s',
      'shift_s',
      'cap_s',
      'phase_s',
      'green_length_s',
      'departure_s',
      'width_s',
      'arrival_from_s',
      'arrival_until_s',
      'green_from_s',
      'green_until_s',
      'min_margin_s',
    ],
  ]
  s.rows.forEach((r, i) =>
    r.directions.forEach((d, k) =>
      rows.push([
        r.name,
        k ? 'reverse' : 'forward',
        p.cycle,
        r.shift,
        r.limit,
        d.phase,
        p.signals[i][2 + 2 * k],
        s.starts[k],
        s.widths[k],
        d.arrive,
        d.until,
        d.open,
        d.close,
        d.slack,
      ]),
    ),
  )
  return rows.map((r) => r.join(',')).join('\n') + '\n'
}
// Round travel times outward. Reject unrepresentable durations instead of clipping.
export function bySpeed(p, slow, fast) {
  validate(p)
  assert(int(slow, 1, 80) && int(fast, slow, 80), 'speed')
  const next = structuredClone(p)
  next.legs = p.legs.map(([m]) => {
    const lo = Math.floor((36 * m) / (10 * fast)),
      hi = Math.ceil((36 * m) / (10 * slow))
    assert(lo >= 1 && hi <= 900, 'duration')
    return [m, lo, hi, lo, hi]
  })
  return next
}
