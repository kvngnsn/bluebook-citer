// Heuristic request parser (no model). Ported from the source app's fallback
// parser and extended to read pin pages, an embedded reporter citation,
// document type and placement from plain text.
//
// In the Claude skill, Claude does the parsing and passes explicit flags
// (--pin, --doc, --placement); this parser is the fallback for direct CLI use.
// It extracts WHAT the user means. It never produces reporter, page, court or
// year components — those come from CourtListener.

import { parseCitationString } from './citation.mjs'

/**
 * @typedef {Object} ParsedIntent
 * @property {'case' | 'statute' | 'unknown'} sourceType
 * @property {string} [caseName]
 * @property {string} [citationGuess]   e.g. "576 U.S. 644"
 * @property {string} [pinpointPages]   e.g. "651" or "651-52"
 * @property {'academic' | 'practitioner' | 'unknown'} docType
 * @property {'textual' | 'clause' | 'unknown'} placement
 * @property {boolean} isShortFormContext
 * @property {boolean} needsClarification
 * @property {string} [clarifyingQuestion]
 */

const PIN = String.raw`\d+(?:\s*[-–]\s*\d+)?(?:\s*(?:,|&)\s*\d+(?:\s*[-–]\s*\d+)?)*`

// "volume reporter page": reporter tokens start with a capital letter, or are a
// series marker such as 2d / 3d / 4th; e.g. "U.S.", "F. Supp. 3d", "F.4th".
const EMBEDDED_CITE = new RegExp(
  String.raw`(?:^|[\s,;(])(\d{1,4})\s+((?:[A-Z][A-Za-z0-9.'&]*|\d(?:d|th|st|nd|rd))(?:\s+(?:[A-Z][A-Za-z0-9.'&]*|\d(?:d|th|st|nd|rd)))*?)\s+(\d{1,6})(?=$|[\s,;)])`,
)
const PIN_AFTER_CITE = new RegExp(String.raw`^\s*(?:,\s*(?:at\s+)?|\s+at\s+)(${PIN})`, 'i')
const PIN_EXPLICIT = new RegExp(String.raw`(?:^|,\s*|\s+)(?:at|page|pages|pg\.?|pp?\.|pin(?:\s?cite)?|pincite)\s+(${PIN})`, 'i')
const PIN_TRAILING = new RegExp(String.raw`,\s*(${PIN})\s*$`)

const ACADEMIC = /\b(law[- ]review|(?:for|in) (?:a|an|the|my) journal|journal article|footnotes?|academic|whitepages|seminar paper|scholarly)\b/i
const PRACTITIONER = /\b((?:for|in) (?:a|an|the|my) (?:brief|motion|filing)|memo|memorandum|court filing|pleading|practitioner|bluepages)\b/i
const TEXTUAL = /\b(textual(?: sentence)?|in (?:a|the|my) sentence|in (?:the )?text|in prose|as the subject)\b/i
const CLAUSE = /\b(citation (?:sentence|clause)|cite clause|clause|standalone(?: cite)?|string cite)\b/i
const STATUTE = /(\bu\.?\s?s\.?\s?c\.?\b|§|\bc\.?\s?f\.?\s?r\.?\b|\bstatute\b|\bsection \d)/i
const SHORT = /\b(short form|short cite|subsequent cite|supra)\b|(?:^|\s)id\.?(?=\s|$)/i

// Directive phrases removed before the remainder is treated as a case name.
const STRIP = [
  /\b(?:for|in)\s+(?:a|an|the|my)\s+(?:law[- ]review(?:\s+(?:article|footnote|note))?|journal(?:\s+(?:article|footnote))?|footnote|seminar paper|academic (?:paper|article)|scholarly (?:paper|article)|brief|motion|memo(?:randum)?|court filing|filing|pleading|textual sentence|sentence|citation (?:sentence|clause)|clause|string cite)\b/gi,
  /\b(?:as\s+(?:a|an|the)\s+)?(?:academic|practitioner|textual|bluepages|whitepages)(?:\s+(?:style|form|format|citation|cite|sentence|clause))?\b/gi,
  /\b(?:as\s+(?:a|an|the)\s+)?(?:citation (?:sentence|clause)|standalone cite|string cite)\b/gi,
  /\b(?:in (?:the )?text|in prose|as the subject|(?:in\s+(?:a\s+)?)?footnotes?)\b/gi,
  /\b(?:short form|short cite|subsequent cite|id\. form)\b/gi,
  /(?:^|\s)(?:and\s+)?id\.?(?=\s|$)/gi,
]
const LEAD = /^(?:please\s+)?(?:(?:can you\s+)?(?:give|get|show)\s+me\s+|i\s+need\s+|need\s+|what(?:'s| is)\s+)?(?:the\s+|a\s+)?(?:full\s+)?(?:bluebook\s+)?(?:(?:cite|citation|cites|citations)\b\s*)?(?:(?:for|of|to)\b\s*)?:?\s*/i
const VAGUE = /^that\s+|\s+case$/gi

function normPin(s) {
  return s
    .replace(/\s*([-–])\s*/g, '$1')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*&\s*/g, ' & ')
    .trim()
}

function tidyName(s) {
  return s
    .replace(/[“”"]/g, '')
    .replace(/\s*\([^)]*\d{4}\)\s*\.?\s*$/, '') // pasted "(court year)" parenthetical
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:–-]+/, '')
    .replace(/[\s,;:?!–-]+$/, '')
    .trim()
}

function base(p) {
  return {
    sourceType: 'case',
    docType: 'unknown',
    placement: 'unknown',
    isShortFormContext: false,
    needsClarification: false,
    ...p,
  }
}

/**
 * Parse a free-text citation request.
 * @param {string} text
 * @param {{ lastClusterId?: number }} [context]
 * @returns {ParsedIntent}
 */
export function parseRequest(text, context = {}) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  if (!raw) {
    return base({ sourceType: 'unknown', needsClarification: true, clarifyingQuestion: 'What case do you want to cite?' })
  }

  const docType = ACADEMIC.test(raw) && !PRACTITIONER.test(raw) ? 'academic' : PRACTITIONER.test(raw) && !ACADEMIC.test(raw) ? 'practitioner' : 'unknown'
  const placement = TEXTUAL.test(raw) && !CLAUSE.test(raw) ? 'textual' : CLAUSE.test(raw) && !TEXTUAL.test(raw) ? 'clause' : 'unknown'
  const isShortFormContext = SHORT.test(raw)
  const common = { docType, placement, isShortFormContext }

  // Embedded reporter citation, e.g. "Obergefell v. Hodges, 576 U.S. 644, 651".
  let rest = raw
  let citationGuess
  let pinpointPages
  const cm = rest.match(EMBEDDED_CITE)
  if (cm) {
    const candidate = `${cm[1]} ${cm[2]} ${cm[3]}`
    const parsed = parseCitationString(candidate)
    if (parsed) {
      citationGuess = `${parsed.volume} ${parsed.reporter} ${parsed.page}`
      const start = cm.index + cm[0].indexOf(cm[1])
      const end = cm.index + cm[0].length
      const after = rest.slice(end)
      const pm = after.match(PIN_AFTER_CITE)
      let cut = end
      if (pm) {
        pinpointPages = normPin(pm[1])
        cut = end + pm[0].length
      }
      // Drop a trailing "(court year)" parenthetical the user may have pasted.
      const tail = rest.slice(cut).replace(/^\s*\([^)]*\)\s*\.?/, ' ')
      rest = `${rest.slice(0, start)} ${tail}`
    }
  }

  // Statutes / regulations are out of scope (federal cases only).
  if (!citationGuess && STATUTE.test(raw)) {
    return base({ ...common, sourceType: 'statute' })
  }

  for (const re of STRIP) rest = rest.replace(re, ' ')
  rest = rest.replace(/\s+/g, ' ').trim()

  if (!pinpointPages) {
    const pm = rest.match(PIN_EXPLICIT) || rest.match(PIN_TRAILING)
    if (pm) {
      pinpointPages = normPin(pm[1])
      rest = rest.slice(0, pm.index) + ' ' + rest.slice(pm.index + pm[0].length)
    }
  }

  rest = rest.replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(VAGUE, '')
  const caseName = tidyName(rest) || undefined

  if (citationGuess) {
    return base({ ...common, citationGuess, caseName, pinpointPages })
  }
  if (!caseName) {
    if (isShortFormContext && context.lastClusterId) return base({ ...common, pinpointPages })
    return base({
      ...common,
      sourceType: 'unknown',
      pinpointPages,
      needsClarification: true,
      clarifyingQuestion: 'Which case do you want to cite? Give the party names or a reporter citation.',
    })
  }
  // Free text with or without "v." is treated as a case-name guess.
  return base({ ...common, caseName, pinpointPages })
}
