// End-to-end pipeline against recorded CourtListener fixtures. No network.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createCache } from '../lib/cache.mjs'
import { createClient } from '../lib/courtlistener.mjs'
import { groupAndRank, resolveCitation } from '../lib/resolve.mjs'
import { fakeFetch, recordedRoutes } from './helpers.mjs'

const NOW = new Date('2026-11-26T00:00:00Z')
function setup(route = recordedRoutes) {
  const f = fakeFetch(route)
  const client = createClient({ token: 'test-token', fetchImpl: f, now: () => NOW })
  const cache = createCache(null)
  return { f, client, cache }
}
const full = (r) => r.citation.variants.find((x) => x.kind === 'full').text
const short = (r) => r.citation.variants.find((x) => x.kind === 'short').text

test('name + bare pin: procedural orders collapse into the merits opinion', async () => {
  const { f, client, cache } = setup()
  const r = await resolveCitation('Obergefell v. Hodges, 651', { client, cache })
  assert.equal(r.status, 'ok')
  assert.equal(r.components.clusterId, 2812209)
  assert.equal(full(r), 'Obergefell v. Hodges, 576 U.S. 644, 651 (2015).')
  assert.equal(short(r), 'Obergefell, 576 U.S. at 651.')
  assert.equal(r.citation.variants[2].text, 'Id. at 651.')
  assert.equal(f.calls.length, 1)
  assert.match(decodeURIComponent(f.calls[0].url), /q=caseName:\(Obergefell\+Hodges\)|q=caseName:\(Obergefell Hodges\)/)
})

test('exact citation -> citation lookup; SCOTUS needs no docket fetch', async () => {
  const { f, client, cache } = setup()
  const r = await resolveCitation('576 U.S. 644', { client, cache, pin: '651-52', docType: 'academic' })
  assert.equal(r.status, 'ok')
  assert.equal(full(r), 'Obergefell v. Hodges, 576 U.S. 644, 651-52 (2015).')
  assert.equal(r.citation.variants[0].markdown, 'Obergefell v. Hodges, 576 U.S. 644, 651-52 (2015).')
  assert.equal(f.calls.length, 1)
})

test('cluster without a court -> docket fetch supplies the court parenthetical', async () => {
  const { f, client, cache } = setup()
  const r = await resolveCitation('253 F.3d 34', { client, cache })
  assert.equal(r.status, 'ok')
  assert.equal(full(r), 'United States v. Microsoft Corp., 253 F.3d 34 (D.C. Cir. 2001).')
  assert.equal(f.calls.length, 2)
  assert.match(f.calls[1].url, /\/dockets\/69418670\/\?fields=court_id/)
})

test('several distinct decisions -> candidate list, then --cluster resolves from cache offline', async () => {
  const { f, client, cache } = setup()
  const r = await resolveCitation('Authors Guild v. Google', { client, cache })
  assert.equal(r.status, 'choose')
  assert.deepEqual(
    r.candidates.map((c) => [c.clusterId, c.citation]),
    [
      [3124896, '804 F.3d 202'],
      [983661, '721 F.3d 132'], // two 2013 2d Cir. clusters collapsed, most-cited kept
      [2476173, '770 F. Supp. 2d 666'],
      [8726429, '954 F. Supp. 2d 282'],
      [8781589, '282 F.R.D. 384'],
    ],
  )
  const before = f.calls.length
  const picked = await resolveCitation('Authors Guild v. Google', { client, cache, clusterId: 3124896, offline: true, placement: 'textual' })
  assert.equal(picked.status, 'ok')
  assert.equal(picked.fromCache, true)
  assert.equal(full(picked), 'Authors Guild v. Google, Inc., 804 F.3d 202 (2d Cir. 2015).')
  assert.equal(f.calls.length, before)
})

test('several same-named decisions -> only the exact-name matches are offered', async () => {
  const { client, cache } = setup()
  const r = await resolveCitation('Brown v. Board of Education', { client, cache })
  assert.equal(r.status, 'choose')
  assert.deepEqual(
    r.candidates.map((c) => c.citation),
    // 348 U.S. 886 (a 1954 order) shares name+year+court with Brown I, so it is
    // collapsed into the more-cited decision; Brown I and Brown II stay apart.
    ['347 U.S. 483, 74 S. Ct. 686, 98 L. Ed. 873', '349 U.S. 294, 75 S. Ct. 753, 99 L. Ed. 2d 1083'],
  )
  const brown = await resolveCitation('', { client, cache, clusterId: 105221, offline: true, placement: 'clause' })
  assert.equal(full(brown), 'Brown v. Bd. of Educ., 347 U.S. 483 (1954).')
})

test('one exact-name match among several hits is taken', async () => {
  const { client, cache } = setup()
  const r = await resolveCitation('Loper Bright Enterprises v. Raimondo', { client, cache, placement: 'clause' })
  assert.equal(r.status, 'ok')
  assert.equal(full(r), 'Loper Bright Enters. v. Raimondo, 603 U.S. 369 (2024).')
})

test('citation not found but a name was given -> name search, with a warning', async () => {
  const { client, cache } = setup()
  const r = await resolveCitation('Obergefell v. Hodges, 999 U.S. 999', { client, cache })
  assert.equal(r.status, 'ok')
  assert.equal(full(r), 'Obergefell v. Hodges, 576 U.S. 644 (2015).')
  assert.match(r.citation.warnings[0], /did not find the citation "999 U\.S\. 999"/)
})

test('nothing found -> not_found', async () => {
  const { client, cache } = setup()
  assert.equal((await resolveCitation('Zzyzx v. Qwerty', { client, cache })).status, 'not_found')
  assert.equal((await resolveCitation('999 U.S. 999', { client, cache })).status, 'not_found')
})

test('offline with an empty cache: error, no request, no guessed components', async () => {
  const { f, client, cache } = setup()
  const r = await resolveCitation('Obergefell v. Hodges', { client, cache, offline: true })
  assert.equal(r.status, 'error')
  assert.equal(r.errorKind, 'offline')
  assert.equal(r.citation, undefined)
  assert.equal(f.calls.length, 0)
})

test('network failure and missing token surface as errors with no citation', async () => {
  const down = setup(() => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))
  const r1 = await resolveCitation('Obergefell v. Hodges', { client: down.client, cache: down.cache })
  assert.equal(r1.status, 'error')
  assert.equal(r1.errorKind, 'network')
  assert.equal(r1.citation, undefined)

  const f = fakeFetch(() => [401, { detail: 'Authentication credentials were not provided.' }])
  const anon = createClient({ token: '', fetchImpl: f })
  const r2 = await resolveCitation('576 U.S. 644', { client: anon, cache: createCache(null) })
  assert.equal(r2.errorKind, 'auth')
  assert.equal(f.calls[0].headers.Authorization, undefined)
})

test('statutes are out of scope; empty requests ask for a case', async () => {
  const { f, client, cache } = setup()
  assert.equal((await resolveCitation('42 U.S.C. § 1983', { client, cache })).status, 'unsupported')
  assert.equal((await resolveCitation('', { client, cache })).status, 'clarify')
  assert.equal(f.calls.length, 0)
})

test('JSON cache file persists components and name/citation keys', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bluebook-citer-'))
  const path = join(dir, 'cache.json')
  const { f, client } = setup()
  const r = await resolveCitation('Obergefell v. Hodges', { client, cache: createCache(path) })
  assert.equal(r.status, 'ok')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(saved.index['obergefell v hodges'], 2812209)
  assert.equal(saved.index['576 us 644'], 2812209)

  const again = await resolveCitation('576 U.S. 644', { client, cache: createCache(path), offline: true })
  assert.equal(again.status, 'ok')
  assert.equal(again.fromCache, true)
  assert.equal(f.calls.length, 1)
})

test('groupAndRank keeps a high court and the decision it reviewed apart', () => {
  const ranked = groupAndRank([
    { clusterId: 1, caseName: 'A v. B', year: 2020, courtId: 'ca4', citeCount: 5, citations: [] },
    { clusterId: 2, caseName: 'A v. B', year: 2020, courtId: 'scotus', citeCount: 50, citations: [] },
    { clusterId: 3, caseName: 'A v. B.', year: 2020, courtId: 'scotus', citeCount: 1, citations: [] },
  ])
  assert.deepEqual(ranked.map((c) => c.clusterId), [2, 1])
})
