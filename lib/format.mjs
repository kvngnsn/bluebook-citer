// Deterministic citation formatter.
//
// THIS is the trust boundary: every page number, reporter, court, and year that
// appears in a citation is read from structured case components (sourced from
// CourtListener) and assembled here in code. No model supplies these.

import {
  abbreviationFor,
  getCourtRule,
  isKnownReporter,
  reporterPreferenceFor,
  usageNotes,
} from './rules.mjs'

/**
 * @typedef {Object} CaseComponents
 * @property {number} clusterId
 * @property {string} caseName             e.g. "Obergefell v. Hodges"
 * @property {string} [caseNameShort]      e.g. "Obergefell"
 * @property {{volume:string, reporter:string, page:string, type?:string}[]} citations  all parallel cites
 * @property {string} [courtId]            CourtListener court_id, e.g. "scotus", "ca4", "vaed"
 * @property {string} [courtName]          full court name
 * @property {string} [courtCitationString] CourtListener's own court string (fallback)
 * @property {string} [dateFiled]          ISO date
 * @property {number} [year]
 * @property {number} [citeCount]
 * @property {string} [absoluteUrl]
 * @property {string} source               where the components came from
 * @property {string} [fetchedAt]
 */

/** @typedef {'academic' | 'practitioner' | 'unknown'} DocType */
/** @typedef {'textual' | 'clause' | 'unknown'} Placement */

// Common litigants / procedural phrases that make a poor short-form name.
const WEAK_SHORT_NAMES = /^(united states( of america)?|u\.s\.|state|people|commonwealth|in re\b.*|ex parte\b.*)$/i

// ── Court level inference ────────────────────────────────────────────────────
function inferLevelFromReporter(reporter) {
  if (reporter === 'U.S.' || reporter === 'S. Ct.' || reporter.startsWith('L. Ed.')) return 'supreme'
  if (/^F\. Supp\./.test(reporter)) return 'district'
  if (/^F\.(\d|$)/.test(reporter) || reporter === 'F.' || /^F\.\dth?$/.test(reporter)) return 'circuit'
  return undefined
}

export function courtLevel(c) {
  const rule = getCourtRule(c.courtId)
  if (rule) return rule.level
  for (const cite of c.citations || []) {
    const lvl = inferLevelFromReporter(cite.reporter)
    if (lvl) return lvl
  }
  return undefined
}

// ── Reporter selection (Bluebook reporter preference) ────────────────────────
export function pickReporter(c, level) {
  const cites = c.citations || []
  if (cites.length === 0) return undefined
  const pref = reporterPreferenceFor(level)
  for (const token of pref) {
    const hit = cites.find((x) => x.reporter === token)
    if (hit) return hit
  }
  // No preferred match: fall back to an "official"-typed cite, else the first.
  return cites.find((x) => x.type === 'official') || cites[0]
}

// ── Case-name abbreviation (Table 6) ─────────────────────────────────────────
// `mode: 'clause'` abbreviates every covered word; `mode: 'textual'` abbreviates
// only the always-abbreviated common words.
export function abbreviateName(name, mode) {
  const parties = name.split(/\s+v\.\s+/)
  return parties.map((party) => abbreviateParty(party, mode)).join(' v. ')
}

function abbreviateParty(party, mode) {
  return party
    .split(/\s+/)
    .map((tok) => {
      // Split surrounding punctuation off the word so "Company," still matches.
      const m = tok.match(/^([^A-Za-z]*)([A-Za-z'&.]+?)([^A-Za-z]*)$/)
      if (!m) return tok
      const [, pre, word, post] = m
      const rule = abbreviationFor(word)
      if (!rule) return tok
      if (mode === 'textual' && !rule.always) return tok
      return pre + rule.abbr + post
    })
    .join(' ')
}

function firstParty(name) {
  return name.split(/\s+v\.\s+/)[0].trim()
}

// ── Court parenthetical ──────────────────────────────────────────────────────
// Returns the court string (may be "") and whether we fell back to CourtListener.
function courtParenthetical(c, chosen) {
  const rule = getCourtRule(c.courtId)
  // SCOTUS / U.S. Reports: the reporter identifies the Court, so omit it.
  // S. Ct. and L. Ed. report only the Supreme Court, so the same holds when
  // the court id is missing (e.g. a cluster from citation lookup).
  const scotusReporter = chosen && inferLevelFromReporter(chosen.reporter) === 'supreme'
  if (rule?.omitInParenthetical || chosen?.reporter === 'U.S.' || (!rule && scotusReporter)) {
    return { court: '', fellBack: false, omitted: true }
  }
  if (rule?.bluebook) return { court: rule.bluebook, fellBack: false, omitted: false }
  if (c.courtCitationString) return { court: c.courtCitationString, fellBack: true, omitted: false }
  if (c.courtId) return { court: c.courtId, fellBack: true, omitted: false }
  return { court: '', fellBack: false, omitted: false }
}

// ── Assembly helpers ─────────────────────────────────────────────────────────
function parenthetical(court, year) {
  const inner = [court, year != null ? String(year) : ''].filter(Boolean).join(' ')
  return inner ? ` (${inner})` : ''
}

function italic(s) {
  return `*${s}*`
}

function citeString(x) {
  return `${x.volume} ${x.reporter} ${x.page}`
}

/** Normalize a user-supplied pin: trim, drop a leading "at"/"p."/"page". */
export function normalizePin(pin) {
  return String(pin || '')
    .trim()
    .replace(/^(at|pp?\.|pages?|pg\.?)\s+/i, '')
    .trim()
}

// ── Public API ───────────────────────────────────────────────────────────────
/**
 * Assemble full / short / id. citations from structured components.
 * @param {CaseComponents} c
 * @param {{ pinpointPages?: string, docType?: DocType, placement?: Placement }} [opts]
 */
export function formatCase(c, opts = {}) {
  const warnings = []
  const placement = opts.placement || 'unknown'
  const docType = opts.docType || 'unknown'
  const nameMode = placement === 'textual' ? 'textual' : 'clause'

  const level = courtLevel(c)
  const chosen = pickReporter(c, level)
  const source = { name: sourceName(c), url: absoluteUrl(c), clusterId: c.clusterId }

  if (!chosen) {
    return {
      caseName: c.caseName,
      variants: [],
      docType,
      placement,
      warnings: ['No reporter citation is available for this case yet, so a citation cannot be assembled.'],
      components: { chosen: null, unused: [], court: null, year: c.year ?? null, level: level ?? null },
      source,
    }
  }

  const { court, fellBack, omitted } = courtParenthetical(c, chosen)
  if (fellBack) {
    warnings.push(
      `Court abbreviation "${court}" came from CourtListener's data rather than the built-in table — double-check it against Bluebook Table 1.`,
    )
  }
  if (!court && !omitted) {
    warnings.push(
      'No court was found for this case, so the parenthetical has only the year. A lower-court cite needs the court in the parenthetical — add it by hand (verify).',
    )
  }
  if (c.year == null) warnings.push('No decision year was found for this case; the year is required in the parenthetical.')
  if (!isKnownReporter(chosen.reporter)) {
    warnings.push(
      `Reporter "${chosen.reporter}" is not in the encoded federal reporter table. Check it against Bluebook Table 1; database cites (WL, LEXIS) also need a docket number and exact date, which this tool does not add (verify).`,
    )
  }
  if (!level && c.courtId && !getCourtRule(c.courtId)) {
    warnings.push(
      `Court "${c.courtId}" is outside the encoded federal tables. State-court rules (official vs. regional reporter, parallel cites, court parentheticals) are not encoded — verify the whole cite.`,
    )
  }

  const pin = normalizePin(opts.pinpointPages)
  const nameClause = abbreviateName(c.caseName, nameMode)
  const shortName = (c.caseNameShort && c.caseNameShort.trim()) || firstParty(c.caseName)
  if (WEAK_SHORT_NAMES.test(shortName)) {
    warnings.push(
      `The short-form name "${shortName}" is a common litigant or procedural phrase. Bluebook short forms normally use a distinctive party name instead — edit the short form by hand (verify).`,
    )
  }

  const vol = chosen.volume
  const rep = chosen.reporter
  const page = chosen.page
  const paren = parenthetical(court, c.year)

  // FULL ────────────────────────────────────────────────────────────────────
  // In academic (footnote) style the case name in a FULL citation clause is
  // roman, not italicized; it is italicized in practitioner style, in textual
  // sentences, and in short forms (see usage.academicVsPractitioner).
  const italicizeFull = docType !== 'academic' || placement === 'textual'
  const fullCore = `${vol} ${rep} ${page}${pin ? `, ${pin}` : ''}${paren}.`
  const full = {
    kind: 'full',
    text: `${nameClause}, ${fullCore}`,
    markdown: `${italicizeFull ? italic(nameClause) : nameClause}, ${fullCore}`,
    whenToUse: usageNotes.full,
  }

  // SHORT ─────────────────────────────────────────────────────────────────────
  const shortPage = pin || '___'
  if (!pin) warnings.push('The short form points to a specific page — supply the page you are citing to replace "___".')
  const shortCore = `${vol} ${rep} at ${shortPage}.`
  const short = {
    kind: 'short',
    text: `${shortName}, ${shortCore}`,
    markdown: `${italic(shortName)}, ${shortCore}`,
    whenToUse: usageNotes.short,
  }

  // ID. ───────────────────────────────────────────────────────────────────────
  const id = {
    kind: 'id',
    text: pin ? `Id. at ${pin}.` : 'Id.',
    markdown: pin ? `*Id.* at ${pin}.` : '*Id.*',
    whenToUse: usageNotes.id,
  }

  // Contextual notes.
  if (chosen.reporter === 'U.S.') {
    warnings.push(usageNotes.scotusReporter)
  } else if (level === 'supreme') {
    warnings.push(
      `No U.S. Reports cite is in the CourtListener record for this case, so the ${chosen.reporter} cite was used (preference: U.S., then S. Ct., then L. Ed.). Check whether a U.S. Reports cite has since issued (verify).`,
    )
  }
  if (placement === 'unknown') warnings.push(usageNotes.textualVsClause)
  if (docType === 'academic' || docType === 'practitioner') warnings.push(usageNotes.academicVsPractitioner)

  return {
    caseName: c.caseName,
    variants: [full, short, id],
    docType,
    placement,
    warnings: dedupe(warnings),
    components: {
      chosen: citeString(chosen),
      unused: (c.citations || []).filter((x) => x !== chosen).map(citeString),
      court: court || null,
      courtId: c.courtId ?? null,
      year: c.year ?? null,
      dateFiled: c.dateFiled ?? null,
      level: level ?? null,
    },
    source,
  }
}

function sourceName(c) {
  return c.source === 'courtlistener' || !c.source ? 'CourtListener' : String(c.source)
}

function absoluteUrl(c) {
  if (!c.absoluteUrl) return undefined
  if (c.absoluteUrl.startsWith('http')) return c.absoluteUrl
  return `https://www.courtlistener.com${c.absoluteUrl}`
}

function dedupe(arr) {
  return Array.from(new Set(arr))
}
