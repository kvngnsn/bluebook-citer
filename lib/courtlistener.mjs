// CourtListener REST v4 client: returns STRUCTURED case components, never
// finished citation strings.
//
//   search by name  -> GET  /search/?q=...&type=o     (fuzzy resolution)
//   citation lookup -> POST /citation-lookup/         (eyecite-backed, exact)
//   cluster by id   -> GET  /clusters/{id}/           (authoritative citations)
//   docket court    -> GET  /dockets/{id}/?fields=court_id
//                      (clusters carry no court; the docket does)
//
// As of Nov 2026, all four endpoints answer 401 without a token. Send one with
// COURTLISTENER_TOKEN. Default limits for a free account (CourtListener docs):
// 5 requests/minute, 50/hour, 125/day; citation lookup is also capped at
// 60 valid citations/minute.

import { cleanCaseName, normalizeReporter, parseCitationStrings, yearFromDate } from './citation.mjs'

export const DEFAULT_BASE_URL = 'https://www.courtlistener.com/api/rest/v4'
const DEFAULT_TIMEOUT_MS = 15000
const USER_AGENT = 'bluebook-citer/0.1'

export class CourtListenerError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, kind: 'auth' | 'rate' | 'http' | 'network' | 'timeout' | 'parse' }} info
   */
  constructor(message, info) {
    super(message)
    this.name = 'CourtListenerError'
    this.status = info.status
    this.kind = info.kind
  }
}

/** Token from the environment. COURTLISTENER_TOKEN is the documented name. */
export function tokenFromEnv(env = process.env) {
  return env.COURTLISTENER_TOKEN || env.COURTLISTENER_API_TOKEN || env.COURTLISTENER_API_KEY || ''
}

// ── Field extraction (defensive: endpoints vary in shape) ────────────────────
function courtIdFrom(obj) {
  if (typeof obj.court_id === 'string' && obj.court_id) return obj.court_id
  const courtUrl = obj.court
  if (typeof courtUrl === 'string') {
    const m = courtUrl.match(/\/courts\/([^/]+)\//)
    if (m) return m[1]
  }
  return undefined
}

function docketIdFrom(obj) {
  if (obj.docket_id != null && Number.isFinite(Number(obj.docket_id))) return Number(obj.docket_id)
  if (typeof obj.docket === 'string') {
    const m = obj.docket.match(/\/dockets\/(\d+)\//)
    if (m) return Number(m[1])
  }
  return undefined
}

function citationsFrom(obj) {
  const raw = obj.citations ?? obj.citation
  if (!Array.isArray(raw)) return []
  // Structured form (citation-lookup, clusters): array of {volume, reporter, page, type}.
  if (raw.length && typeof raw[0] === 'object' && raw[0] !== null) {
    return raw
      .filter((x) => x && x.volume != null && x.reporter && x.page != null)
      .map((x) => {
        const out = { volume: String(x.volume), reporter: normalizeReporter(String(x.reporter)), page: String(x.page) }
        if (x.type != null) out.type = String(x.type)
        return out
      })
  }
  // String form (search): array of "576 U.S. 644".
  return parseCitationStrings(raw.filter((x) => typeof x === 'string'))
}

function opinionIdFrom(obj) {
  if (Array.isArray(obj.opinions) && obj.opinions[0]?.id) return Number(obj.opinions[0].id)
  if (Array.isArray(obj.sub_opinions) && obj.sub_opinions[0]) {
    const m = String(obj.sub_opinions[0]).match(/opinions\/(\d+)/)
    if (m) return Number(m[1])
  }
  return undefined
}

/** Map any CourtListener search result / cluster object to case components. */
export function mapToComponents(obj, now = new Date()) {
  if (!obj || typeof obj !== 'object') return null
  const clusterId = Number(obj.cluster_id ?? obj.id)
  if (!Number.isFinite(clusterId)) return null
  const caseNameRaw = obj.case_name || obj.caseName || obj.case_name_full || obj.caseNameFull
  if (!caseNameRaw) return null
  const dateFiled = obj.date_filed ?? obj.dateFiled ?? undefined
  const citeCount =
    typeof obj.citeCount === 'number'
      ? obj.citeCount
      : typeof obj.citation_count === 'number'
        ? obj.citation_count
        : undefined
  const c = {
    clusterId,
    caseName: cleanCaseName(caseNameRaw),
    caseNameShort: (obj.case_name_short ?? obj.caseNameShort) || undefined,
    citations: citationsFrom(obj),
    courtId: courtIdFrom(obj),
    // Search results carry the full court name as a plain string; clusters
    // carry no court (or a URL) — skip those.
    courtName: typeof obj.court === 'string' && !obj.court.includes('/') ? obj.court : undefined,
    courtCitationString: obj.court_citation_string || undefined,
    dateFiled,
    year: yearFromDate(dateFiled),
    precedentialStatus: obj.precedential_status ?? obj.status ?? undefined,
    citeCount,
    opinionId: opinionIdFrom(obj),
    docketId: docketIdFrom(obj),
    absoluteUrl: obj.absolute_url ?? undefined,
    source: 'courtlistener',
    fetchedAt: now.toISOString(),
  }
  for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k]
  return c
}

// Build a CourtListener `caseName` field query from a case name. Default
// full-text search matches the words anywhere in an opinion, so cases that
// merely cite the target flood the results; a caseName field query targets
// the case name itself.
const NAME_STOPWORDS = new Set(['v', 'vs', 'the', 'of', 'and', 'in', 'a', 'an', 'et', 'al', 'ex', 'rel'])
export function buildCaseNameQuery(name) {
  const tokens = String(name)
    .replace(/[^A-Za-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !NAME_STOPWORDS.has(t.toLowerCase()))
  return tokens.length ? `caseName:(${tokens.join(' ')})` : String(name)
}

function clustersFromLookup(data, now) {
  const items = Array.isArray(data) ? data : []
  const out = []
  for (const item of items) {
    if (item?.status && item.status !== 200 && item.status !== 300) continue
    const clusters = Array.isArray(item?.clusters) ? item.clusters : []
    for (const cl of clusters) {
      const mapped = mapToComponents(cl, now)
      if (mapped) out.push(mapped)
    }
  }
  return out
}

/**
 * @param {{ token?: string, baseUrl?: string, fetchImpl?: typeof fetch, timeoutMs?: number, now?: () => Date }} [opts]
 */
export function createClient(opts = {}) {
  const token = opts.token ?? tokenFromEnv()
  const baseUrl = (opts.baseUrl || process.env.COURTLISTENER_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const fetchImpl = opts.fetchImpl || globalThis.fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const now = opts.now || (() => new Date())
  let requests = 0

  async function clFetch(path, init = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new CourtListenerError('No fetch implementation is available (Node 18+ is required).', { kind: 'network' })
    }
    const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT, ...(init.headers || {}) }
    if (token) headers.Authorization = `Token ${token}`
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    let res
    requests++
    try {
      res = await fetchImpl(`${baseUrl}${path}`, { ...init, headers, signal: ctrl.signal })
    } catch (e) {
      const timedOut = e?.name === 'AbortError'
      throw new CourtListenerError(
        timedOut
          ? `CourtListener did not answer within ${Math.round(timeoutMs / 1000)} s.`
          : `Could not reach CourtListener (${e?.cause?.code || e?.message || 'network error'}). No network access means no components, so no citation was produced.`,
        { kind: timedOut ? 'timeout' : 'network' },
      )
    } finally {
      clearTimeout(timer)
    }
    // Without a token, CourtListener answers 401, or (for some HTTP clients,
    // including Node's fetch) a 405 "Human Verification" HTML page.
    if (res.status === 401 || res.status === 403 || (!token && res.status === 405)) {
      throw new CourtListenerError(
        token
          ? `CourtListener rejected the token (HTTP ${res.status}). Check COURTLISTENER_TOKEN.`
          : `CourtListener refused an anonymous request (HTTP ${res.status}). Search, citation lookup and clusters need an API token: set COURTLISTENER_TOKEN (free account at courtlistener.com). No citation was produced.`,
        { status: res.status, kind: 'auth' },
      )
    }
    if (res.status === 429) {
      let detail = ''
      try {
        const body = await res.json()
        detail = body?.detail || body?.wait_until || ''
      } catch {
        /* ignore */
      }
      throw new CourtListenerError(`CourtListener rate limit hit${detail ? `: ${detail}` : ''}. Try again shortly.`, {
        status: 429,
        kind: 'rate',
      })
    }
    if (!res.ok) throw new CourtListenerError(`CourtListener returned HTTP ${res.status}.`, { status: res.status, kind: 'http' })
    try {
      return await res.json()
    } catch {
      throw new CourtListenerError('CourtListener returned a response that is not JSON.', { status: res.status, kind: 'parse' })
    }
  }

  return {
    hasToken: Boolean(token),
    baseUrl,
    get requestCount() {
      return requests
    },

    /** Fuzzy case-law search. Returns mapped components in relevance order. */
    async searchByName(query, limit = 20, orderBy) {
      const qs = new URLSearchParams({ q: query, type: 'o' })
      if (orderBy) qs.set('order_by', orderBy)
      const data = await clFetch(`/search/?${qs.toString()}`)
      const results = Array.isArray(data?.results) ? data.results : []
      const at = now()
      return results
        .map((r) => mapToComponents(r, at))
        .filter(Boolean)
        .slice(0, limit)
    },

    /** Exact eyecite-backed lookup of a "volume reporter page" citation. */
    async lookupByCitation(volume, reporter, page) {
      const body = new URLSearchParams({ volume, reporter, page })
      const data = await clFetch('/citation-lookup/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      })
      return clustersFromLookup(data, now())
    },

    /** Eyecite parse of free text that may contain one or more citations. */
    async lookupByText(text) {
      const body = new URLSearchParams({ text })
      const data = await clFetch('/citation-lookup/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      })
      return clustersFromLookup(data, now())
    },

    /** Full cluster by id: complete parallel citations + case_name_short. */
    async getCluster(clusterId) {
      const data = await clFetch(`/clusters/${encodeURIComponent(clusterId)}/`)
      return mapToComponents(data, now())
    },

    /** court_id for a docket (clusters do not carry the court themselves). */
    async getDocketCourtId(docketId) {
      const data = await clFetch(`/dockets/${encodeURIComponent(docketId)}/?fields=court_id,court`)
      return courtIdFrom(data || {})
    },
  }
}
