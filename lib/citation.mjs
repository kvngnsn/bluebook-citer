// Citation-string parsing/normalization (lightweight, eyecite-style).
//
// CourtListener's citation-lookup and cluster endpoints return structured
// {volume, reporter, page} objects, but its search endpoint returns bare
// citation STRINGS (e.g. "576 U.S. 644"). This module turns those strings into
// structured components so the formatter only ever works with components,
// never a finished string.

import { correctReporter } from './rules.mjs'

/** @typedef {{ volume: string, reporter: string, page: string, type?: string }} ReporterCite */

const WS = /\s+/g

/** Collapse internal whitespace; trim. */
export function normalizeSpacing(s) {
  return String(s).replace(WS, ' ').trim()
}

/**
 * Parse a single reporter citation string. Volume is the leading integer,
 * page is the trailing integer, the reporter is everything between. Handles
 * multi-token reporters like "F. Supp. 3d" because the series marker ("3d")
 * is not a bare integer and so is not mistaken for the page.
 *
 * "576 U.S. 644"        -> { volume: "576", reporter: "U.S.", page: "644" }
 * "123 F. Supp. 3d 456" -> { volume: "123", reporter: "F. Supp. 3d", page: "456" }
 *
 * @returns {ReporterCite | null}
 */
export function parseCitationString(raw) {
  if (!raw) return null
  // Drop any trailing parenthetical (court/year) or pincite the string may carry.
  const cleaned = normalizeSpacing(String(raw).split('(')[0])
  const m = cleaned.match(/^(\d+)\s+(.+?)\s+(\d+)\b/)
  if (!m) return null
  const [, volume, reporterRaw, page] = m
  return { volume, reporter: normalizeReporter(reporterRaw), page }
}

/** Parse every citation string in a list, dropping unparseable ones. */
export function parseCitationStrings(raws) {
  const out = []
  for (const r of raws) {
    const c = parseCitationString(r)
    if (c) out.push(c)
  }
  return out
}

/** Normalize a reporter token's spacing/punctuation toward our rules tokens. */
export function normalizeReporter(token) {
  let t = normalizeSpacing(token)
  // Common CourtListener / OCR spacing variants -> canonical Table-1 tokens.
  t = t
    .replace(/^U\.\s*S\.$/i, 'U.S.')
    .replace(/^S\.\s*Ct\.$/i, 'S. Ct.')
    .replace(/^L\.\s*Ed\.\s*2d$/i, 'L. Ed. 2d')
    .replace(/^L\.\s*Ed\.$/i, 'L. Ed.')
  // Correct tokens whose CourtListener abbreviation differs from Bluebook
  // (e.g. NY Appellate Division 1st series "A.D." -> "App. Div.").
  return correctReporter(t)
}

/** Tidy a CourtListener case name (collapse whitespace; fix the "v. ." artifact). */
export function cleanCaseName(name) {
  return String(name)
    .replace(/\s+/g, ' ')
    .replace(/\bv\.\s*\.\s*/gi, 'v. ') // CourtListener sometimes stores "Adams v. . Bullock"
    .replace(/\s+,/g, ',')
    .trim()
}

/** A bare "volume reporter page" the user typed, e.g. for direct lookup. */
export function looksLikeCitation(s) {
  return /^\s*\d+\s+\S.*\s+\d+\s*$/.test(String(s)) && parseCitationString(s) !== null
}

/** Year out of an ISO date string (CourtListener date_filed). */
export function yearFromDate(date) {
  if (!date) return undefined
  const m = String(date).match(/^(\d{4})/)
  return m ? Number(m[1]) : undefined
}
