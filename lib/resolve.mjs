// Resolution pipeline (no model):
//   1. Parse the request (lib/parse.mjs), with explicit options taking priority
//   2. Fetch/confirm components: local cache first, CourtListener on a miss
//   3. Pick the case (exact citation, single hit, exact name match, or --cluster)
//   4. Format deterministically (lib/format.mjs)
//
// Name resolution: CourtListener's relevance order alone does not surface
// landmark cases (procedural orders and modern same-name cases outrank the
// merits opinion). So we fetch a relevance page, collapse near-duplicate
// clusters by name+year+court (keeping the most-cited, i.e. the merits
// opinion), and re-rank by citation count.

import { looksLikeCitation, parseCitationString } from './citation.mjs'
import { buildCaseNameQuery, CourtListenerError } from './courtlistener.mjs'
import { courtLevel, formatCase } from './format.mjs'
import { parseRequest } from './parse.mjs'
import { getCourtRule, isKnownReporter, reporterPreferenceFor } from './rules.mjs'

const SEARCH_FETCH = 20 // one relevance page before re-ranking
const MAX_CANDIDATES = 5

export function normalizeName(s) {
  return String(s).toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
}

// Collapse near-duplicate clusters of the SAME decision (same name+year+court:
// keep the most-cited) while keeping genuinely different decisions apart — a
// high-court opinion is NOT merged with the lower-court decision it reviewed
// (same name+year, different court). Then order by citation count.
export function groupAndRank(cands) {
  const groups = new Map()
  for (const c of cands) {
    const k = `${normalizeName(c.caseName)}|${c.year ?? ''}|${c.courtId ?? ''}`
    const cur = groups.get(k)
    if (!cur || (c.citeCount ?? 0) > (cur.citeCount ?? 0)) groups.set(k, c)
  }
  return [...groups.values()].sort((a, b) => (b.citeCount ?? 0) - (a.citeCount ?? 0))
}

// Reporters never shown in a candidate's parallel cite (vendor/online trackers).
const JUNK_REPORTER = /LEXIS|\bWL\b|U\.S\.L\.W\.|L\. Weekly|A\.L\.R\.|Fed\. R\.|Ohio \d/i
// Regional reporters are listed after the official reporter.
const REGIONAL = new Set([
  'N.E.', 'N.E.2d', 'N.E.3d', 'N.W.', 'N.W.2d', 'S.E.', 'S.E.2d', 'S.W.', 'S.W.2d', 'S.W.3d',
  'So.', 'So. 2d', 'So. 3d', 'P.', 'P.2d', 'P.3d', 'A.', 'A.2d', 'A.3d',
  'N.Y.S.', 'N.Y.S.2d', 'N.Y.S.3d',
])

/** Parallel citation for a candidate list, e.g. "576 U.S. 644, 135 S. Ct. 2584". */
export function parallelCitation(c) {
  const cites = c.citations || []
  // Federal reporters from the rules table first, in preference order.
  const known = cites.filter((x) => isKnownReporter(x.reporter))
  if (known.length) {
    const pref = reporterPreferenceFor(courtLevel(c))
    const rank = (x) => (pref.indexOf(x.reporter) === -1 ? pref.length : pref.indexOf(x.reporter))
    return known
      .slice()
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 3)
      .map((x) => `${x.volume} ${x.reporter} ${x.page}`)
      .join(', ')
  }
  const real = cites.filter((x) => !JUNK_REPORTER.test(x.reporter))
  const ordered = (real.length ? real : cites)
    .slice()
    .sort((a, b) => Number(REGIONAL.has(a.reporter)) - Number(REGIONAL.has(b.reporter)))
  return ordered
    .slice(0, 3)
    .map((x) => `${x.volume} ${x.reporter} ${x.page}`)
    .join(', ')
}

function displayCourt(c) {
  const rule = getCourtRule(c.courtId)
  return c.courtName || rule?.bluebook || c.courtCitationString || c.courtId
}

function absUrl(c) {
  if (!c.absoluteUrl) return undefined
  return c.absoluteUrl.startsWith('http') ? c.absoluteUrl : `https://www.courtlistener.com${c.absoluteUrl}`
}

function citeKeys(c) {
  return (c.citations || []).map((x) => `${x.volume} ${x.reporter} ${x.page}`)
}

function toCandidate(c, i) {
  return {
    n: i + 1,
    clusterId: c.clusterId,
    caseName: c.caseName,
    citation: parallelCitation(c),
    court: displayCourt(c),
    year: c.year,
    citeCount: c.citeCount,
    url: absUrl(c),
  }
}

function errorResult(e, intent, client) {
  const kind = e instanceof CourtListenerError ? e.kind : 'network'
  const message =
    e instanceof CourtListenerError ? e.message : `Unexpected error while reaching CourtListener: ${e?.message || e}`
  return { status: 'error', errorKind: kind, message, intent, requests: client?.requestCount ?? 0 }
}

/**
 * Resolve a request to a formatted citation.
 *
 * @param {string} request  free text, e.g. "Obergefell v. Hodges, 651"
 * @param {{
 *   client?: ReturnType<import('./courtlistener.mjs').createClient>,
 *   cache?: ReturnType<import('./cache.mjs').createCache>,
 *   offline?: boolean,
 *   pin?: string, docType?: string, placement?: string,
 *   caseName?: string, citation?: string, clusterId?: number,
 * }} opts
 */
export async function resolveCitation(request, opts = {}) {
  const { client, cache, offline = false } = opts
  const parsed = parseRequest(request || '')
  const intent = {
    ...parsed,
    caseName: opts.caseName || parsed.caseName,
    citationGuess: opts.citation || parsed.citationGuess,
    pinpointPages: opts.pin || parsed.pinpointPages,
    docType: opts.docType || parsed.docType,
    placement: opts.placement || parsed.placement,
  }
  if (opts.caseName || opts.citation || opts.clusterId) {
    intent.sourceType = 'case'
    intent.needsClarification = false
    delete intent.clarifyingQuestion
  }
  const fmtOpts = { pinpointPages: intent.pinpointPages, docType: intent.docType, placement: intent.placement }
  const requests = () => client?.requestCount ?? 0
  const warnings = []

  if (intent.sourceType === 'statute') {
    return {
      status: 'unsupported',
      message:
        'This tool formats federal CASE citations only. Statutes, regulations and secondary sources are not encoded. Give a case name or a reporter citation.',
      intent,
      requests: requests(),
    }
  }
  if (intent.needsClarification && !opts.clusterId) {
    return { status: 'clarify', message: intent.clarifyingQuestion || 'Which case do you want to cite?', intent, requests: requests() }
  }

  const needNetwork = () => {
    if (offline) {
      throw new CourtListenerError(
        'Offline mode: this case is not in the local cache, so no components are available. No citation was produced (components are never guessed).',
        { kind: 'offline' },
      )
    }
    if (!client) throw new CourtListenerError('No CourtListener client is configured.', { kind: 'network' })
  }

  let chosen
  let fromCache = false
  let candidates = []
  let unambiguous = false

  try {
    if (opts.clusterId) {
      chosen = cache?.getByClusterId(opts.clusterId) || null
      fromCache = Boolean(chosen)
      if (!chosen) {
        needNetwork()
        chosen = await client.getCluster(opts.clusterId)
      }
      if (!chosen) return { status: 'not_found', message: `No CourtListener cluster ${opts.clusterId}.`, intent, requests: requests() }
    } else {
      const exactCitation = Boolean(intent.citationGuess && looksLikeCitation(intent.citationGuess))
      if (exactCitation) {
        const p = parseCitationString(intent.citationGuess)
        const key = `${p.volume} ${p.reporter} ${p.page}`
        const hit = cache?.getByKey(key)
        if (hit) {
          chosen = hit
          fromCache = true
        } else {
          needNetwork()
          candidates = groupAndRank(await client.lookupByCitation(p.volume, p.reporter, p.page))
          if (candidates.length === 1) {
            chosen = candidates[0]
            unambiguous = true
          } else if (candidates.length === 0 && intent.caseName) {
            warnings.push(
              `CourtListener did not find the citation "${key}". The components below come from a name search for "${intent.caseName}" instead — compare them with the cite you have.`,
            )
          }
        }
      }
      if (!chosen && candidates.length === 0 && intent.caseName) {
        const hit = cache?.getByKey(intent.caseName)
        if (hit) {
          chosen = hit
          fromCache = true
        } else {
          needNetwork()
          let raw = await client.searchByName(buildCaseNameQuery(intent.caseName), SEARCH_FETCH)
          if (raw.length === 0) raw = await client.searchByName(intent.caseName, SEARCH_FETCH)
          candidates = groupAndRank(raw)
        }
      }

      if (!chosen) {
        if (candidates.length === 0) {
          const what = intent.caseName || intent.citationGuess || 'that request'
          return {
            status: 'not_found',
            message: `No matching case found on CourtListener for "${what}". Try the full party names or a reporter citation such as "576 U.S. 644".`,
            intent,
            requests: requests(),
          }
        }
        if (candidates.length === 1) {
          chosen = candidates[0]
          unambiguous = true
        } else {
          const queryName = intent.caseName ? normalizeName(intent.caseName) : ''
          const exact = queryName ? candidates.filter((c) => normalizeName(c.caseName) === queryName) : []
          if (exact.length === 1) {
            chosen = exact[0]
            unambiguous = true
          } else {
            const pool = (exact.length > 1 ? exact : candidates).slice(0, MAX_CANDIDATES)
            for (const c of pool) cache?.putCase(c, citeKeys(c))
            cache?.save()
            return {
              status: 'choose',
              message: `More than one case matches "${intent.caseName || intent.citationGuess}". Re-run with --cluster <id> for the one you mean.`,
              candidates: pool.map(toCandidate),
              intent,
              requests: requests(),
            }
          }
        }
      }
    }

    // Clusters (citation lookup / cluster fetch) carry no court; the docket
    // does. Lower-court cites need it for the parenthetical.
    if (!chosen.courtId && chosen.docketId && courtLevel(chosen) !== 'supreme' && !offline && client) {
      try {
        const courtId = await client.getDocketCourtId(chosen.docketId)
        if (courtId) chosen = { ...chosen, courtId }
      } catch (e) {
        warnings.push(`Could not fetch the court for this case (${e?.message || e}).`)
      }
    }
  } catch (e) {
    return errorResult(e, intent, client)
  }

  const keys = citeKeys(chosen)
  if (unambiguous && intent.caseName) keys.push(intent.caseName)
  cache?.putCase(chosen, keys)
  cache?.save()

  const citation = formatCase(chosen, fmtOpts)
  citation.warnings = [...warnings, ...(citation.warnings || [])]
  return {
    status: 'ok',
    message: fromCache ? 'Components from the local cache (originally fetched from CourtListener).' : 'Components fetched from CourtListener.',
    citation,
    components: chosen,
    fromCache,
    intent,
    requests: requests(),
  }
}
