// CLI: argument handling, output, exit codes, and the worked examples in
// examples/*.md (each example's expected output must match the real CLI run
// against the recorded fixtures). No network.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { main, parseArgs } from '../bin/cite.mjs'
import { fakeFetch, recordedRoutes } from './helpers.mjs'

const BIN = fileURLToPath(new URL('../bin/cite.mjs', import.meta.url))
const ROUTES = {
  recorded: recordedRoutes,
  offline: () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }),
}

async function run(args, { route = 'recorded', env = { COURTLISTENER_TOKEN: 'test-token' } } = {}) {
  let stdout = ''
  let stderr = ''
  const f = fakeFetch(ROUTES[route])
  const code = await main(args, { stdout: { write: (s) => (stdout += s) }, stderr: { write: (s) => (stderr += s) }, env, fetch: f })
  return { code, stdout, stderr, calls: f.calls }
}

// Minimal shell-words split: double-quoted strings and bare words.
function shellWords(s) {
  return [...s.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1] : m[2]))
}

test('parseArgs: flags, values, validation', () => {
  assert.deepEqual(parseArgs(['Obergefell v. Hodges', '--pin', '651', '--doc=academic']), {
    _: ['Obergefell v. Hodges'],
    pin: '651',
    doc: 'academic',
  })
  assert.throws(() => parseArgs(['--doc', 'blog']), /academic or practitioner/)
  assert.throws(() => parseArgs(['--placement', 'footnote']), /textual or clause/)
  assert.throws(() => parseArgs(['--cluster', 'abc']), /number/)
  assert.throws(() => parseArgs(['--bogus']), /unknown option/)
  assert.throws(() => parseArgs(['--pin']), /needs a value/)
})

test('usage errors exit 1; --help and --version exit 0', async () => {
  assert.equal((await run([])).code, 1)
  assert.equal((await run(['--doc', 'blog', 'x'])).code, 1)
  const help = await run(['--help'])
  assert.equal(help.code, 0)
  assert.match(help.stdout, /COURTLISTENER_TOKEN/)
  assert.match((await run(['--version'])).stdout, /^\d+\.\d+\.\d+\n$/)
})

test('--json output carries the formatted citation, components and disclaimer', async () => {
  const r = await run(['Obergefell v. Hodges, 651', '--no-cache', '--json'])
  assert.equal(r.code, 0)
  const j = JSON.parse(r.stdout)
  assert.equal(j.status, 'ok')
  assert.equal(j.citation.variants[0].text, 'Obergefell v. Hodges, 576 U.S. 644, 651 (2015).')
  assert.equal(j.components.clusterId, 2812209)
  assert.match(j.disclaimer, /not legal advice/)
})

test('exit codes: 2 for choose / unsupported, 3 for no components', async () => {
  assert.equal((await run(['Authors Guild v. Google', '--no-cache'])).code, 2)
  assert.equal((await run(['42 U.S.C. § 1983', '--no-cache'])).code, 2)
  const off = await run(['Obergefell v. Hodges', '--no-cache'], { route: 'offline' })
  assert.equal(off.code, 3)
  assert.match(off.stdout, /No network access means no components/)
  const cacheDir = mkdtempSync(join(tmpdir(), 'bluebook-citer-cli-'))
  const offline = await run(['Obergefell v. Hodges', '--offline', '--cache', join(cacheDir, 'c.json')])
  assert.equal(offline.code, 3)
  assert.equal(offline.calls.length, 0)
})

test('--components formats a local file and labels it as not fetched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bluebook-citer-comp-'))
  const file = join(dir, 'doe.json')
  writeFileSync(file, JSON.stringify({ caseName: 'Doe v. Roe', citations: [{ volume: '999', reporter: 'F.4th', page: '10' }], courtId: 'ca4', year: 2025 }))
  const r = await run(['--components', file, '--pin', '12'])
  assert.equal(r.code, 0)
  assert.match(r.stdout, /Doe v\. Roe, 999 F\.4th 10, 12 \(4th Cir\. 2025\)\./)
  assert.match(r.stdout, /not fetched from CourtListener/)
  assert.equal(r.calls.length, 0)
})

test('the real binary runs under node with no network (spawned)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bluebook-citer-bin-'))
  const r = spawnSync(process.execPath, [BIN, 'Obergefell v. Hodges', '--offline', '--cache', join(dir, 'c.json')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
  })
  assert.equal(r.status, 3)
  assert.match(r.stdout, /Offline mode/)
  const h = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' })
  assert.equal(h.status, 0)
})

const EX_DIR = new URL('../examples/', import.meta.url)
for (const name of readdirSync(EX_DIR).filter((f) => f.endsWith('.md')).sort()) {
  test(`example ${name} matches the CLI`, async () => {
    const md = readFileSync(new URL(name, EX_DIR), 'utf8')
    const route = (md.match(/<!-- fixture: (\w+) -->/) || [, 'recorded'])[1]
    const blocks = [...md.matchAll(/```sh\n(node bin\/cite\.mjs [^\n]+)\n```\n+\*\*Output:\*\*\n+```text\n([\s\S]*?)```/g)]
    assert.ok(blocks.length > 0, 'example has at least one command + output pair')
    for (const [, cmd, expected] of blocks) {
      const args = shellWords(cmd).slice(2)
      const r = await run([...args, '--no-cache'], { route })
      assert.equal(r.stdout, expected, `output of: ${cmd}`)
    }
  })
}
