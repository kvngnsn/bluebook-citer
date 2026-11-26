// CourtListener client: field mapping from recorded fixtures + HTTP error
// handling with a fake fetch. No network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildCaseNameQuery, createClient, CourtListenerError, mapToComponents, tokenFromEnv } from '../lib/courtlistener.mjs'
import { fakeFetch, fixture, recordedRoutes } from './helpers.mjs'

const NOW = new Date('2026-11-26T00:00:00Z')

test('maps a v4 search result (citation strings, court_id, citeCount)', () => {
  const r = fixture('search-obergefell.json').results[3]
  const c = mapToComponents(r, NOW)
  assert.equal(c.clusterId, 2812209)
  assert.equal(c.caseName, 'Obergefell v. Hodges')
  assert.equal(c.courtId, 'scotus')
  assert.equal(c.courtName, 'Supreme Court of the United States')
  assert.equal(c.year, 2015)
  assert.equal(c.citeCount, 976)
  assert.equal(c.opinionId, 2812209)
  assert.deepEqual(
    c.citations.map((x) => `${x.volume} ${x.reporter} ${x.page}`),
    ['192 L. Ed. 2d 609', '135 S. Ct. 2584', '2015 U.S. LEXIS 4250', '576 U.S. 644'],
  )
})

test('maps a v4 cluster (structured citations, no court, docket id, citation_count)', () => {
  const c = mapToComponents(fixture('cluster-185418.json'), NOW)
  assert.equal(c.clusterId, 185418)
  assert.equal(c.courtId, undefined)
  assert.equal(c.docketId, 69418670)
  assert.equal(c.caseNameShort, undefined) // CourtListener stores "" for this case
  assert.equal(c.citeCount, 511)
  assert.deepEqual(c.citations[0], { volume: '253', reporter: 'F.3d', page: '34', type: '1' })
})

test('buildCaseNameQuery targets the caseName field (ported)', () => {
  assert.equal(buildCaseNameQuery('Adams v. Bullock'), 'caseName:(Adams Bullock)')
  assert.equal(buildCaseNameQuery('Brown v. Board of Education of Topeka'), 'caseName:(Brown Board Education Topeka)')
  assert.equal(buildCaseNameQuery('v.'), 'v.')
})

test('tokenFromEnv prefers COURTLISTENER_TOKEN and accepts the source app names', () => {
  assert.equal(tokenFromEnv({ COURTLISTENER_TOKEN: 'a', COURTLISTENER_API_TOKEN: 'b' }), 'a')
  assert.equal(tokenFromEnv({ COURTLISTENER_API_KEY: 'c' }), 'c')
  assert.equal(tokenFromEnv({}), '')
})

test('client sends the token header and the documented request shapes', async () => {
  const f = fakeFetch(recordedRoutes)
  const client = createClient({ token: 'test-token', fetchImpl: f, now: () => NOW, baseUrl: 'https://cl.example.org/api/rest/v4' })
  const s = await client.searchByName('caseName:(Obergefell Hodges)')
  assert.equal(s.length, 4)
  const l = await client.lookupByCitation('576', 'U.S.', '644')
  assert.equal(l[0].clusterId, 2812209)
  assert.equal(await client.getDocketCourtId(69418670), 'cadc')
  assert.equal(client.requestCount, 3)
  assert.equal(f.calls[0].headers.Authorization, 'Token test-token')
  assert.match(f.calls[0].url, /^https:\/\/cl\.example\.org\/api\/rest\/v4\/search\/\?q=caseName/)
  assert.equal(f.calls[1].method, 'POST')
  assert.equal(f.calls[1].body, 'volume=576&reporter=U.S.&page=644')
})

test('lookup skips not-found items', async () => {
  const client = createClient({ token: 't', fetchImpl: fakeFetch(recordedRoutes) })
  assert.deepEqual(await client.lookupByCitation('999', 'U.S.', '999'), [])
})

async function errorOf(p) {
  try {
    await p
  } catch (e) {
    return e
  }
  assert.fail('expected an error')
}

test('HTTP errors map to kinds: auth, rate, http, network, timeout', async () => {
  const mk = (route, token = 't') => createClient({ token, fetchImpl: fakeFetch(route), timeoutMs: 50 })
  let e = await errorOf(mk(() => [401, { detail: 'Invalid token.' }]).getCluster(1))
  assert.ok(e instanceof CourtListenerError)
  assert.equal(e.kind, 'auth')
  assert.match(e.message, /rejected the token/)

  e = await errorOf(mk(() => [405, '<html>Human Verification</html>'], '').getCluster(1))
  assert.equal(e.kind, 'auth')
  assert.match(e.message, /COURTLISTENER_TOKEN/)

  e = await errorOf(mk(() => [429, { detail: 'Request was throttled.' }]).getCluster(1))
  assert.equal(e.kind, 'rate')
  assert.match(e.message, /throttled/)

  e = await errorOf(mk(() => [500, {}]).getCluster(1))
  assert.equal(e.kind, 'http')

  e = await errorOf(mk(() => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })).getCluster(1))
  assert.equal(e.kind, 'network')
  assert.match(e.message, /ENOTFOUND/)

  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
  e = await errorOf(mk(() => abort).getCluster(1))
  assert.equal(e.kind, 'timeout')
})
