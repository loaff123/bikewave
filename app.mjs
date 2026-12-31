import { bySpeed, solve, profiles, parse, csv, inspect } from './core.mjs'
import { sample, hill, fog } from './presets.mjs'
const $ = (id) => document.getElementById(id)
let zh = false,
  base = false,
  scenario = 0,
  p,
  plan,
  model,
  shown
const examples = [sample, hill, fog],
  t = (a, b) => (zh ? b : a)
const signed = (x) => (x > 0 ? '+' + x : String(x))
const line = (x, y, x2, y2, color, weight = 1) =>
  `<line x1="${x}" x2="${x2}" y1="${y}" y2="${y2}" stroke="${color}" stroke-width="${weight}"/>`
function chart() {
  const { rows, starts, widths } = shown,
    c = p.cycle
  const compact = $('chart').clientWidth < 530
  const left = Math.max(98, Math.max(...rows.map((r) => r.name.length)) * 16 + 18)
  const top = 26,
    step = 53,
    right = compact ? Math.max(362, left + 255) : 790,
    height = top + step * rows.length + 9
  const last = Math.max(
    c,
    ...model.flatMap((r) => r.hi.map((h, k) => h + (starts[k] ?? 0) + widths[k])),
  )
  const tick = [
    5, 10, 15, 20, 30, 40, 60, 90, 120, 180, 300, 600, 900, 1800, 3600, 7200, 10800, 21600,
  ].find((v) => last <= Math.floor((right - left) / (last > 999 ? 80 : 55)) * v)
  const max = Math.ceil(last / tick) * tick,
    unit = (right - left) / max
  const X = (v) => left + unit * v,
    Y = (i, k) => top + step * i + 19 + 14 * k
  let s = ''
  for (let i = 0; i <= max; i += tick) {
    s +=
      line(X(i), top, X(i), height - 8, '#dbe5df') +
      `<text x="${X(i)}" y="16" text-anchor="middle">${i}s</text>`
  }
  s += `<text x="4" y="16">${t('Time (s)', '时间 (s)')}</text>`
  const colors = ['#2256b0', '#ae430d']
  for (let k = 0; k < 2; k++) {
    if (!widths[k]) continue
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].directions[k],
        b = rows[i].directions[k]
      const poly = [
        [X(a.arrive), Y(i - 1, k)],
        [X(b.arrive), Y(i, k)],
        [X(b.until), Y(i, k)],
        [X(a.until), Y(i - 1, k)],
      ]
      s += `<polygon points="${poly.join(' ')}" fill="${colors[k]}" fill-opacity=".15" stroke="${colors[k]}" stroke-width="1.5" ${k ? 'stroke-dasharray="5 3"' : ''}/>`
    }
  }
  rows.forEach((r, i) => {
    s += `<text x="4" y="${Y(i, 0) + 6}" font-weight="700">${r.name}</text><text x="4" y="${Y(i, 0) + 23}">${signed(r.shift)} s</text>`
    r.directions.forEach((d, k) => {
      const y = Y(i, k),
        id = 'pat' + i + 'd' + k
      const w = model[i].length[k]
      s += `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${X(d.phase)}" y="${y - 5}" width="${unit * c}" height="10"><rect width="${unit * w}" height="10" rx="${Math.min(2, (unit * w) / 4)}" fill="#91cbae"/></pattern><rect x="${left}" y="${y - 5}" width="${right - left}" height="10" fill="#e9efeb"/><rect x="${left}" y="${y - 5}" width="${right - left}" height="10" fill="url(#${id})"/>`
      if (widths[k]) {
        s += line(X(d.arrive), y, X(d.until), y, colors[k], 6)
        s += `<circle cx="${X(k ? d.until : d.arrive)}" cy="${y}" r="3" fill="white" stroke="${colors[k]}" stroke-width="2"/>`
      }
    })
  })
  $('chart').innerHTML =
    `<svg viewBox="0 0 ${right + 36} ${height}" aria-hidden="true" font-size="15" fill="#263e37">${s}</svg>`
}
let custom = null
function refresh() {
  $('notice').textContent = ''
  $('mode').textContent = custom
    ? t('Manual shifts · CSV follows this preview.', '手动调整 · CSV 将导出当前预览。')
    : ''

  const best = plan.frontier.findLast((v) => v.cost <= p.budget)
  plan.best = best
  const zero = plan.frontier[0]
  shown = inspect(p, custom ?? (base ? zero.shifts : best.shifts))
  $('shifts').value = shown.rows.map((r) => r.shift).join(', ')
  $('detail').hidden = plan.frontier.length === 1
  $('costs').innerHTML = plan.frontier
    .slice(1)
    .map((r) => '<div>' + r.width + ' s → ' + r.cost + ' s</div>')
    .join('')
  const { rows, starts, widths, cost } = shown,
    common = Math.min(...widths)
  const full = plan.frontier.at(-1),
    next = plan.frontier[best.width + 1]
  $('money').textContent = p.budget + ' s'
  $('budget').value = p.budget
  $('budget').setAttribute('aria-valuetext', p.budget + t(' seconds', ' 秒'))
  $('bars').innerHTML = plan.frontier
    .slice(1)
    .map(
      (r) =>
        `<span class="${r === best ? 'active' : r.cost <= p.budget ? 'in' : ''}" style="height:${Math.max(3, (100 * r.cost) / (full.cost || 1))}%" title="${r.width} s · ${r.cost} s"></span>`,
    )
    .join('')
  $('bars').hidden = !full.width
  $('bartext').textContent = full.width
    ? t(
        'Bars show the minimum cost for each width from 1 to ' +
          full.width +
          ' s. Green fits your budget.',
        '每根柱代表 1 至 ' + full.width + ' 秒窗口的最低成本。绿色表示预算内。',
      )
    : t(
        'No positive band fits both directions at any budget.',
        '无论预算多少，双向均可用的窗口都为零。',
      )
  $('next').disabled = !next
  $('next').textContent = next
    ? t(
        'Reach ' + next.width + ' s for ' + next.cost + ' s →',
        '预算调至 ' + next.cost + ' 秒，达到 ' + next.width + ' 秒 →',
      )
    : t('Maximum reached', '已达上限')
  $('before').setAttribute('aria-pressed', base)
  $('after').setAttribute('aria-pressed', !base && !custom)
  const stat = (a, b, d) => `<div><span>${a}</span><b>${b} s</b><small>${d}</small></div>`
  $('stats').innerHTML =
    stat(t('Two-way band', '双向窗口'), common, t('Shift used ', '调整成本 ') + cost + ' s') +
    widths
      .map((w, k) =>
        stat(
          k ? t('Return ↑', '返程 ↑') : t('Outbound ↓', '去程 ↓'),
          w,
          w
            ? t('Leave ', '出发 ') + '[' + starts[k] + ', ' + (starts[k] + w) + ')'
            : t('No window', '无窗口'),
        ),
      )
      .join('')
  const culprit = model.find((r) => Math.min(...r.room) <= 0)
  $('warning').textContent = common
    ? ''
    : culprit
      ? culprit.name +
        t(
          ' · Arrival spread consumes a full green. Offsets alone cannot fix this.',
          ' · 到达时间波动已占满绿灯。仅调整偏移无法解决。',
        )
      : t(
          'No shared positive width with these shifts. Check individual directions below.',
          '当前偏移无法提供双向窗口，请查看各方向结果。',
        )
  chart()
  const pair = (a, b) => (a == null ? '—' : '[' + a + ', ' + b + ')')
  const headers = zh
    ? ['路口', '调整 / 限额', '距起点', '去程到达', '去程绿灯', '返程到达', '返程绿灯', '最小余量']
    : [
        'Signal',
        'Shift / cap',
        'Distance',
        'Out arrival',
        'Out green',
        'Back arrival',
        'Back green',
        'Min margin',
      ]
  let metres = 0
  $('table').innerHTML =
    '<table><thead><tr>' +
    headers.map((h) => '<th scope="col">' + h + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map((r, i) => {
        if (i) metres += p.legs[i - 1][0]
        const cells = [
          signed(r.shift) + ' / ±' + r.limit,
          metres + ' m',
          ...r.directions.flatMap((d) => [pair(d.arrive, d.until), pair(d.open, d.close)]),
          common ? Math.min(...r.directions.map((d) => d.slack)) + ' s' : '—',
        ]
        return `<tr><th scope="row">${r.name}</th>${cells.map((v) => '<td>' + v + '</td>').join('')}</tr>`
      })
      .join('') +
    '</tbody></table>'
}
function render() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  document.title = t('BikeWave · Cycle signal coordination', 'BikeWave · 骑行绿波协调')
  const copy = {
    costlist: ['Width → minimum shift', '窗口宽度 → 最低调整成本'],
    manualLabel: ['Try shifts in signal order (s)', '手动输入各路口偏移（秒）'],
    apply: ['Check shifts', '核验偏移'],
    speed: ['Derive travel times from speed', '从速度推算行程时间'],
    speedHelp: [
      'Replaces both directions in this draft using distances in metres. Whole km/h, 1–80. Times round outwards.',
      '按米数替换草稿中双向时长。速度取 1–80 整数公里/小时，时间向外取整。',
    ],
    min: ['Min', '最低'],
    max: ['Max', '最高'],
    convert: ['Update draft', '更新草稿'],
    edit: ['Edit data', '编辑数据'],
    lang: ['简中', 'English'],
    kicker: [
      scenario === 3 ? 'Custom corridor' : 'Fictional corridor',
      scenario === 3 ? '自定义走廊' : '模拟走廊',
    ],
    title: [
      p.signals[0][0] + ' ↔ ' + p.signals.at(-1)[0],
      p.signals[0][0] + ' ↔ ' + p.signals.at(-1)[0],
    ],
    meta: [
      p.signals.length +
        ' signals · ' +
        p.legs.reduce((s, r) => s + r[0], 0) +
        ' m · ' +
        p.cycle +
        ' s cycle',
      p.signals.length +
        ' 个路口 · ' +
        p.legs.reduce((s, r) => s + r[0], 0) +
        ' 米 · 周期 ' +
        p.cycle +
        ' 秒',
    ],
    budgetLabel: ['Shift budget', '偏移预算'],
    reset: ['Reset', '重置'],
    hint: [
      'Move each signal’s two greens together. The budget counts all seconds shifted, earlier or later.',
      '同一路口双向绿灯一起平移。预算累计各路口提前或延后的秒数。',
    ],
    trade: ['Cost by band width', '窗口宽度与成本'],
    plotTitle: ['Departure windows', '连续出发窗口'],
    before: ['Existing', '原时序'],
    after: ['Optimised', '优化后'],
    explain: [
      'Time runs left to right. Each signal has two rows. Ribbons connect possible arrival times across every allowed ride duration. Times can run into the next cycle.',
      '时间从左到右，每个路口分上下两行。色带连接允许骑行时长下的到达范围。时间可跨至下一周期。',
    ],
    auditTitle: ['Signal timing audit', '逐路口核验'],
    input: ['Input JSON', '输入 JSON'],
    results: ['All costs', '成本明细'],
    csv: ['Export CSV', '导出 CSV'],
    help: [
      'Scroll for all columns. Times are seconds. Each direction uses its longest window. The shorter sets the two-way width. Intervals exclude the right endpoint. A zero margin touches a green boundary.',
      '横向滑动查看所有列。时间单位为秒。各方向取最长窗口，较短者为双向宽度。区间不含右端点，余量为零表示贴合绿灯边界。',
    ],
    foot: [
      'Study model only. No queues, actuated signals or crossing clearance. Changes stay in memory until reload.',
      '仅用于方案研究，不含排队、感应信号和过街清空时间。刷新后编辑内容将丢失。',
    ],
    editTitle: ['Edit corridor', '编辑走廊'],
    schema: [
      'Use whole seconds. Cycle 6–150, budget 0–1800. Enter 2–24 signals [ID, out start, out duration, back start, back duration, shift cap]. Starts run from 0 to cycle − 1, lengths from 1 to cycle − 1, caps up to half a cycle. Between adjacent signals add [metres, out min, out max, back min, back max] in route order.',
      '使用整数秒。周期 6–150，预算 0–1800。输入 2–24 个路口 [编号, 去程起点, 时长, 返程起点, 时长, 调整限额]。起点从 0 到周期减一，时长从 1 到周期减一，限额至多半个周期。相邻路口按去程顺序填写 [米数, 去程最短, 最长, 返程最短, 最长]。',
    ],
    use: ['Calculate', '计算'],
    cancel: ['Cancel', '取消'],
  }
  for (const [id, v] of Object.entries(copy)) $(id).textContent = t(...v)
  $('sample').setAttribute('aria-label', t('Corridor', '走廊'))
  $('sample').innerHTML = examples
    .map(
      (_, i) =>
        `<option value="${i}">${(zh ? ['河畔骑道', '山坡跨周期', '波动过大', '自定义'] : ['River path', 'Hill crossing', 'Wide variation', 'Custom'])[i]}</option>`,
    )
    .join('')
  $('sample').value = scenario
  $('legend').innerHTML = (
    zh
      ? ['去程 ↓ 上行条', '返程 ↑ 下行条', '绿灯']
      : ['Outbound ↓ upper row', 'Return ↑ lower row', 'Green interval']
  )
    .map((v) => '<span>' + v + '</span>')
    .join('')
  $('chart').setAttribute(
    'aria-label',
    t('Signal chart. Values in table below.', '信号图，数据见下表。'),
  )
  $('table').setAttribute('aria-label', $('auditTitle').textContent)
  refresh()
}
function load(i) {
  const value = structuredClone(examples[i]),
    answer = solve(value)
  scenario = i
  p = value
  plan = answer
  model = profiles(p)
  custom = null
  base = false
  $('budget').max = Math.max(
    1,
    p.budget,
    model.reduce((n, r) => n + r.limit, 0),
  )
  render()
}
$('sample').onchange = (e) => load(Number(e.target.value))
$('lang').onclick = () => {
  zh = !zh
  render()
}
$('before').onclick = () => {
  custom = null
  base = true
  refresh()
}
$('after').onclick = () => {
  custom = null
  base = false
  refresh()
}
function change(n) {
  p.budget = n
  custom = null
  base = false
  refresh()
}
$('budget').oninput = (e) => change(Number(e.target.value))
$('reset').onclick = () => change(examples[scenario].budget)
$('next').onclick = () => change(plan.frontier[plan.best.width + 1].cost)
function draft(v) {
  $('raw').value = JSON.stringify(v, null, 2).replace(
    /\[\s+("[^"]+"|\d+),\s+(\d+),\s+(\d+),\s+(\d+),\s+(\d+)(?:,\s+(\d+))?\s+\]/g,
    (s) => s.replace(/\s+/g, ' '),
  )
}
$('edit').onclick = () => {
  draft(p)
  $('speedbox').open = false
  $('speedMsg').textContent = ''
  $('error').textContent = ''
  $('dialog').showModal()
}
$('convert').onclick = () => {
  $('speedMsg').textContent = ''
  try {
    const speeds = ['slow', 'fast'].map((id) => {
      const value = $(id).value.trim()
      return /^[0-9]+$/.test(value) ? Number(value) : NaN
    })
    draft(bySpeed(parse($('raw').value), ...speeds))
    $('error').textContent = ''
    $('speedMsg').textContent = t(
      'Draft updated. Calculate to apply.',
      '草稿已更新，点击计算以应用。',
    )
  } catch (e) {
    $('error').textContent = t(
      'Check JSON, speeds and resulting duration (1–900 s).',
      '检查 JSON、速度及换算结果（1–900 秒）。',
    )
  }
}
$('cancel').onclick = () => $('dialog').close()
$('use').onclick = () => {
  try {
    const v = parse($('raw').value)
    profiles(v)
    examples[3] = v
    load(3)
    $('dialog').close()
  } catch (e) {
    const msg = {
      name: [
        'Use unique IDs of 1–16 characters, letter first, then letters, digits, _ or -.',
        '编号长 1–16，英文字母开头，仅字母、数字、_ 或 -，不可重复。',
      ],
      leg: [
        'Check distances (1–5000 m) and ordered times (1–900 s).',
        '检查距离 (1–5000 米) 及递增或相等的时间 (1–900 秒)。',
      ],
      length: ['Need one fewer leg than signals.', '路段数应比路口数少一。'],
      integer: ['Use integer literals and unique fields.', '请输入整数字面量，字段不可重复。'],
    }
    $('error').textContent =
      t(...(msg[e.message] || ['Check JSON and the bounds above.', '请检查 JSON 和上方范围。'])) +
      ' (' +
      (e instanceof SyntaxError ? 'JSON' : e.message) +
      ')'
  }
}
function download(file, value) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'], {
      type: file.endsWith('csv') ? 'text/csv' : 'application/json',
    }),
  )
  a.download = 'bikewave-' + file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
$('input').onclick = () => download('input.json', p)
$('results').onclick = () => download('frontier.json', plan)
$('csv').onclick = () =>
  download(
    custom ? 'manual.csv' : base ? 'existing.csv' : 'plan.csv',
    csv(
      p,
      shown.rows.map((r) => r.shift),
    ),
  )
$('manual').onsubmit = (e) => {
  e.preventDefault()
  const items = $('shifts')
    .value.split(',')
    .map((s) => s.trim())
  try {
    if (!items.every((v) => /^[+-]?[0-9]+$/.test(v))) throw Error('integer')
    const vector = items.map(Number)
    if (inspect(p, vector).cost > p.budget) throw Error('budget')
    custom = vector
    base = false
    refresh()
    $('plotTitle').tabIndex = -1
    $('plotTitle').focus()
  } catch (e) {
    $('notice').textContent =
      e.message === 'budget'
        ? t('Exceeds the total budget.', '超过总预算。')
        : t(
            'Enter one whole number per signal within its cap, separated by commas.',
            '按路口顺序填写限额内的整数，使用英文逗号分隔。',
          )
  }
}
load(0)
window.addEventListener('resize', chart)
