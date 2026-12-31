import { readFileSync } from 'node:fs'
import { parse, solve, csv } from './core.mjs'
try {
  const [name, ...args] = process.argv.slice(2)
  if (!name || (args.length && (name === 'batch' || args.length !== 1 || args[0] !== '--csv')))
    throw Error('usage')
  const p = parse(
    readFileSync(
      name === 'demo'
        ? new URL('./example.json', import.meta.url)
        : name === '-' || name === 'batch'
          ? 0
          : name,
      'utf8',
    ),
  )
  if (args.length) process.stdout.write(csv(p, solve(p).best.shifts))
  else
    console.log(name === 'batch' ? JSON.stringify(p.map(solve)) : JSON.stringify(solve(p), null, 2))
} catch (e) {
  console.error(
    'BikeWave · ' +
      (e instanceof SyntaxError ? 'JSON' : e.code || e.message) +
      ' · node cli.mjs demo|FILE|- [--csv] or batch',
  )
  process.exitCode = 1
}
