// Typed-by-convention access to the Bluebook FACTS in data/rules.json
// (bundled as lib/rules-data.mjs so no JSON loader or filesystem read is needed).

import { RULES } from './rules-data.mjs'

/** @typedef {'supreme' | 'circuit' | 'district'} CourtLevel */
/** @typedef {{ bluebook: string, omitInParenthetical?: boolean, level: CourtLevel }} CourtRule */
/** @typedef {{ abbr: string, always?: boolean }} AbbrRule */

/** @returns {CourtRule | undefined} */
export function getCourtRule(courtId) {
  if (!courtId) return undefined
  return Object.prototype.hasOwnProperty.call(RULES.courts, courtId) ? RULES.courts[courtId] : undefined
}

/** @returns {string[]} reporter tokens, most preferred first */
export function reporterPreferenceFor(level) {
  if (level && RULES.reporterPreference[level]) return RULES.reporterPreference[level]
  return RULES.reporterPreference.default
}

/** @returns {AbbrRule | undefined} */
export function abbreviationFor(word) {
  return Object.prototype.hasOwnProperty.call(RULES.caseNameAbbreviations, word)
    ? RULES.caseNameAbbreviations[word]
    : undefined
}

export function isKnownReporter(token) {
  return Object.prototype.hasOwnProperty.call(RULES.reporters, token)
}

// Map a CourtListener reporter token to its Bluebook token (e.g. the NY
// Appellate Division first series "A.D." -> "App. Div."). Exact-match only, so
// series variants like "A.D.2d" pass through unchanged.
export function correctReporter(token) {
  return Object.prototype.hasOwnProperty.call(RULES.reporterCorrections, token)
    ? RULES.reporterCorrections[token]
    : token
}

export const usageNotes = RULES.usage
export const rulesVersion = RULES.version
export const coverage = RULES.coverage
