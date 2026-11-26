// Test helpers: recorded CourtListener fixtures + a fake fetch. No network.
//
// Fixtures in test/fixtures/ are trimmed copies of CourtListener REST v4
// records fetched on 2026-11-26 (search results, clusters, a docket). The
// citation-lookup files wrap those real cluster records in the response
// envelope documented for POST /citation-lookup/.

import { readFileSync } from 'node:fs'

export function fixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
}

function response(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      if (typeof body === 'string') throw new SyntaxError('not JSON')
      return body
    },
  }
}

/**
 * Fake fetch routed by URL + body.
 * @param {(req: {url: string, method: string, body: string, headers: Record<string,string>}) => [number, any] | undefined} route
 */
export function fakeFetch(route) {
  const calls = []
  const fn = async (url, init = {}) => {
    const req = { url: String(url), method: init.method || 'GET', body: String(init.body || ''), headers: init.headers || {} }
    calls.push(req)
    const hit = route(req)
    if (!hit) throw new Error(`fakeFetch: no route for ${req.method} ${req.url} ${req.body}`)
    if (hit instanceof Error) throw hit
    return response(hit[0], hit[1])
  }
  fn.calls = calls
  return fn
}

/** Route table covering every recorded fixture. */
export function recordedRoutes(req) {
  const u = decodeURIComponent(req.url.replace(/\+/g, ' '))
  if (req.method === 'POST' && u.endsWith('/citation-lookup/')) {
    const p = new URLSearchParams(req.body)
    const key = p.get('text') || `${p.get('volume')} ${p.get('reporter')} ${p.get('page')}`
    if (key === '576 U.S. 644') return [200, fixture('lookup-576-us-644.json')]
    if (key === '253 F.3d 34') return [200, fixture('lookup-253-f3d-34.json')]
    return [200, fixture('lookup-not-found.json')]
  }
  if (u.includes('/search/')) {
    if (/Obergefell/.test(u)) return [200, fixture('search-obergefell.json')]
    if (/Authors Guild/.test(u)) return [200, fixture('search-authors-guild.json')]
    if (/Microsoft/.test(u)) return [200, fixture('search-microsoft.json')]
    if (/Loper Bright/.test(u)) return [200, fixture('search-loper-bright.json')]
    if (/Brown/.test(u)) return [200, fixture('search-brown.json')]
    return [200, fixture('search-empty.json')]
  }
  if (u.includes('/clusters/185418/')) return [200, fixture('cluster-185418.json')]
  if (u.includes('/clusters/2812209/')) return [200, fixture('cluster-2812209.json')]
  if (u.includes('/dockets/69418670/')) return [200, fixture('docket-69418670.json')]
  if (u.includes('/clusters/3124896/')) return [200, fixture('cluster-3124896.json')]
  if (u.includes('/dockets/2982371/')) return [200, fixture('docket-2982371.json')]
  return [404, { detail: 'Not found.' }]
}
