// Rules builder: the single source of truth for the Bluebook FACTS this tool
// uses. Re-run after editing:
//
//   node scripts/build-rules.mjs
//
// Writes data/rules.json (the data file) and lib/rules-data.mjs (the same
// object as an ES module, so the CLI and the browser demo can import it
// without a JSON loader). test/rules.test.mjs fails if either file drifts
// from this script.
//
// Citation *formats* and required *abbreviations* are facts, not protectable
// expression. This file encodes those facts (which reporter a court is cited
// to, how a word is abbreviated, where each form is used) in our own words and
// structure. It contains NO verbatim Bluebook prose, tables, or examples. The
// example citations used in usage notes are generic/illustrative.
//
// Data as of the AttorneyOS snapshot, Nov 2026. Verify against the current
// edition of The Bluebook before relying on any entry.

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── Reporters (federal) — Table 1 facts: token → metadata ────────────────────
// "reporter" is the abbreviation as it appears in a cite. We never abbreviate
// from the model — CourtListener returns these tokens and we normalize spacing.
const reporters = {
  'U.S.': { name: 'United States Reports (official U.S. Supreme Court reporter)' },
  'S. Ct.': { name: 'Supreme Court Reporter (West, unofficial)' },
  'L. Ed.': { name: "Lawyers' Edition (unofficial)" },
  'L. Ed. 2d': { name: "Lawyers' Edition, Second Series (unofficial)" },
  'F.': { name: 'Federal Reporter (U.S. Courts of Appeals)' },
  'F.2d': { name: 'Federal Reporter, Second Series' },
  'F.3d': { name: 'Federal Reporter, Third Series' },
  'F.4th': { name: 'Federal Reporter, Fourth Series' },
  'F. Supp.': { name: 'Federal Supplement (U.S. District Courts)' },
  'F. Supp. 2d': { name: 'Federal Supplement, Second Series' },
  'F. Supp. 3d': { name: 'Federal Supplement, Third Series' },
}

// Reporter-token corrections: CourtListener stores some reporters with an
// abbreviation that differs from Bluebook Table 1. Keyed by the CourtListener
// token, valued by the correct Bluebook token. Only exact-token matches are
// corrected, so series variants (e.g. "A.D.2d") are untouched.
const reporterCorrections = {
  // New York Appellate Division Reports, FIRST series is "App. Div." in
  // Bluebook (only the 2d/3d series use "A.D.2d"/"A.D.3d"). CourtListener
  // labels the first series "A.D.", which is wrong for a Bluebook cite.
  'A.D.': 'App. Div.',
}

// Reporter preference order, most-preferred first. Bluebook: cite U.S. Supreme
// Court cases to U.S. Reports alone (omit parallel S. Ct./L. Ed.).
const scotusReporterPreference = ['U.S.', 'S. Ct.', 'L. Ed. 2d', 'L. Ed.']
const fedReporterPreference = [
  'F.4th',
  'F.3d',
  'F.2d',
  'F.',
  'F. Supp. 3d',
  'F. Supp. 2d',
  'F. Supp.',
]

// ── Courts (federal) — Table 1 facts: CourtListener court_id → Bluebook court
//    parenthetical. SCOTUS is omitted from the parenthetical because U.S.
//    Reports unambiguously identifies it. court_citation_string from
//    CourtListener is used as a fallback for any id not listed here, so the
//    map need not be exhaustive to stay correct. ──────────────────────────────
const courts = {
  // Supreme Court
  scotus: { bluebook: '', omitInParenthetical: true, level: 'supreme' },

  // Courts of Appeals
  ca1: { bluebook: '1st Cir.', level: 'circuit' },
  ca2: { bluebook: '2d Cir.', level: 'circuit' },
  ca3: { bluebook: '3d Cir.', level: 'circuit' },
  ca4: { bluebook: '4th Cir.', level: 'circuit' },
  ca5: { bluebook: '5th Cir.', level: 'circuit' },
  ca6: { bluebook: '6th Cir.', level: 'circuit' },
  ca7: { bluebook: '7th Cir.', level: 'circuit' },
  ca8: { bluebook: '8th Cir.', level: 'circuit' },
  ca9: { bluebook: '9th Cir.', level: 'circuit' },
  ca10: { bluebook: '10th Cir.', level: 'circuit' },
  ca11: { bluebook: '11th Cir.', level: 'circuit' },
  cadc: { bluebook: 'D.C. Cir.', level: 'circuit' },
  cafc: { bluebook: 'Fed. Cir.', level: 'circuit' },

  // District courts — curated high-frequency set (CourtListener court_id keys).
  // Anything not here falls back to CourtListener's court_citation_string.
  nysd: { bluebook: 'S.D.N.Y.', level: 'district' },
  nyed: { bluebook: 'E.D.N.Y.', level: 'district' },
  nynd: { bluebook: 'N.D.N.Y.', level: 'district' },
  nywd: { bluebook: 'W.D.N.Y.', level: 'district' },
  cacd: { bluebook: 'C.D. Cal.', level: 'district' },
  cand: { bluebook: 'N.D. Cal.', level: 'district' },
  caed: { bluebook: 'E.D. Cal.', level: 'district' },
  casd: { bluebook: 'S.D. Cal.', level: 'district' },
  vaed: { bluebook: 'E.D. Va.', level: 'district' },
  vawd: { bluebook: 'W.D. Va.', level: 'district' },
  mdd: { bluebook: 'D. Md.', level: 'district' },
  dcd: { bluebook: 'D.D.C.', level: 'district' },
  ilnd: { bluebook: 'N.D. Ill.', level: 'district' },
  ilcd: { bluebook: 'C.D. Ill.', level: 'district' },
  ilsd: { bluebook: 'S.D. Ill.', level: 'district' },
  txnd: { bluebook: 'N.D. Tex.', level: 'district' },
  txsd: { bluebook: 'S.D. Tex.', level: 'district' },
  txed: { bluebook: 'E.D. Tex.', level: 'district' },
  txwd: { bluebook: 'W.D. Tex.', level: 'district' },
  flnd: { bluebook: 'N.D. Fla.', level: 'district' },
  flmd: { bluebook: 'M.D. Fla.', level: 'district' },
  flsd: { bluebook: 'S.D. Fla.', level: 'district' },
  paed: { bluebook: 'E.D. Pa.', level: 'district' },
  pamd: { bluebook: 'M.D. Pa.', level: 'district' },
  pawd: { bluebook: 'W.D. Pa.', level: 'district' },
  mad: { bluebook: 'D. Mass.', level: 'district' },
  njd: { bluebook: 'D.N.J.', level: 'district' },
  ded: { bluebook: 'D. Del.', level: 'district' },
  ctd: { bluebook: 'D. Conn.', level: 'district' },
  gand: { bluebook: 'N.D. Ga.', level: 'district' },
  gamd: { bluebook: 'M.D. Ga.', level: 'district' },
  gasd: { bluebook: 'S.D. Ga.', level: 'district' },
  ohnd: { bluebook: 'N.D. Ohio', level: 'district' },
  ohsd: { bluebook: 'S.D. Ohio', level: 'district' },
  mied: { bluebook: 'E.D. Mich.', level: 'district' },
  miwd: { bluebook: 'W.D. Mich.', level: 'district' },
  waed: { bluebook: 'E.D. Wash.', level: 'district' },
  wawd: { bluebook: 'W.D. Wash.', level: 'district' },
  ord: { bluebook: 'D. Or.', level: 'district' },
  azd: { bluebook: 'D. Ariz.', level: 'district' },
  cod: { bluebook: 'D. Colo.', level: 'district' },
  mnd: { bluebook: 'D. Minn.', level: 'district' },
  moed: { bluebook: 'E.D. Mo.', level: 'district' },
  mowd: { bluebook: 'W.D. Mo.', level: 'district' },
  nvd: { bluebook: 'D. Nev.', level: 'district' },
  ksd: { bluebook: 'D. Kan.', level: 'district' },
  laed: { bluebook: 'E.D. La.', level: 'district' },
  lamd: { bluebook: 'M.D. La.', level: 'district' },
  lawd: { bluebook: 'W.D. La.', level: 'district' },
  tned: { bluebook: 'E.D. Tenn.', level: 'district' },
  tnmd: { bluebook: 'M.D. Tenn.', level: 'district' },
  tnwd: { bluebook: 'W.D. Tenn.', level: 'district' },
  nced: { bluebook: 'E.D.N.C.', level: 'district' },
  ncmd: { bluebook: 'M.D.N.C.', level: 'district' },
  ncwd: { bluebook: 'W.D.N.C.', level: 'district' },
  scd: { bluebook: 'D.S.C.', level: 'district' },
  innd: { bluebook: 'N.D. Ind.', level: 'district' },
  insd: { bluebook: 'S.D. Ind.', level: 'district' },
  wied: { bluebook: 'E.D. Wis.', level: 'district' },
  wiwd: { bluebook: 'W.D. Wis.', level: 'district' },
}

// ── Table 6 facts: case-name word abbreviations used in citation clauses.
//    `always: true` marks the words abbreviated even in textual sentences
//    (Bluebook Rule 10.2.1(c) common-word set: &, Ass'n, Bros., Co., Corp.,
//    Inc., Ltd., No.). ──────────────────────────────────────────────────────
const caseNameAbbreviations = {
  Administration: { abbr: 'Admin.' },
  Administrative: { abbr: 'Admin.' },
  America: { abbr: 'Am.' },
  American: { abbr: 'Am.' },
  and: { abbr: '&', always: true },
  Associate: { abbr: 'Assoc.' },
  Associates: { abbr: 'Assocs.' },
  Association: { abbr: "Ass'n", always: true },
  Authority: { abbr: 'Auth.' },
  Avenue: { abbr: 'Ave.' },
  Board: { abbr: 'Bd.' },
  Brothers: { abbr: 'Bros.', always: true },
  Building: { abbr: 'Bldg.' },
  Bureau: { abbr: 'Bur.' },
  Center: { abbr: 'Ctr.' },
  Central: { abbr: 'Cent.' },
  Commission: { abbr: "Comm'n" },
  Committee: { abbr: 'Comm.' },
  Company: { abbr: 'Co.', always: true },
  Corporation: { abbr: 'Corp.', always: true },
  Department: { abbr: "Dep't" },
  Development: { abbr: 'Dev.' },
  Director: { abbr: 'Dir.' },
  Distribution: { abbr: 'Distrib.' },
  District: { abbr: 'Dist.' },
  Division: { abbr: 'Div.' },
  Eastern: { abbr: 'E.' },
  Economic: { abbr: 'Econ.' },
  Education: { abbr: 'Educ.' },
  Electric: { abbr: 'Elec.' },
  Engineering: { abbr: "Eng'g" },
  Enterprise: { abbr: 'Enter.' },
  Enterprises: { abbr: 'Enters.' },
  Environmental: { abbr: 'Envtl.' },
  Equipment: { abbr: 'Equip.' },
  Federal: { abbr: 'Fed.' },
  Federation: { abbr: "Fed'n" },
  Finance: { abbr: 'Fin.' },
  Financial: { abbr: 'Fin.' },
  Foundation: { abbr: 'Found.' },
  General: { abbr: 'Gen.' },
  Government: { abbr: "Gov't" },
  Group: { abbr: 'Grp.' },
  Hospital: { abbr: 'Hosp.' },
  Incorporated: { abbr: 'Inc.', always: true },
  Indemnity: { abbr: 'Indem.' },
  Industries: { abbr: 'Indus.' },
  Industry: { abbr: 'Indus.' },
  Information: { abbr: 'Info.' },
  Institute: { abbr: 'Inst.' },
  Insurance: { abbr: 'Ins.' },
  International: { abbr: "Int'l" },
  Investment: { abbr: 'Inv.' },
  Investments: { abbr: 'Invs.' },
  Laboratory: { abbr: 'Lab.' },
  Limited: { abbr: 'Ltd.', always: true },
  Machine: { abbr: 'Mach.' },
  Management: { abbr: 'Mgmt.' },
  Manufacturer: { abbr: 'Mfr.' },
  Manufacturing: { abbr: 'Mfg.' },
  Maritime: { abbr: 'Mar.' },
  Market: { abbr: 'Mkt.' },
  Medical: { abbr: 'Med.' },
  Memorial: { abbr: "Mem'l" },
  Mortgage: { abbr: 'Mortg.' },
  Mutual: { abbr: 'Mut.' },
  National: { abbr: "Nat'l" },
  Northern: { abbr: 'N.' },
  Number: { abbr: 'No.', always: true },
  Organization: { abbr: 'Org.' },
  Pacific: { abbr: 'Pac.' },
  Partnership: { abbr: "P'ship" },
  Pharmaceutical: { abbr: 'Pharm.' },
  Pharmaceuticals: { abbr: 'Pharm.' },
  Products: { abbr: 'Prods.' },
  Property: { abbr: 'Prop.' },
  Public: { abbr: 'Pub.' },
  Railroad: { abbr: 'R.R.' },
  Railway: { abbr: 'Ry.' },
  Resources: { abbr: 'Res.' },
  Road: { abbr: 'Rd.' },
  Savings: { abbr: 'Sav.' },
  Securities: { abbr: 'Secs.' },
  Security: { abbr: 'Sec.' },
  Service: { abbr: 'Serv.' },
  Services: { abbr: 'Servs.' },
  Society: { abbr: "Soc'y" },
  Southern: { abbr: 'S.' },
  Street: { abbr: 'St.' },
  System: { abbr: 'Sys.' },
  Systems: { abbr: 'Sys.' },
  Technology: { abbr: 'Tech.' },
  Telephone: { abbr: 'Tel.' },
  Transportation: { abbr: 'Transp.' },
  University: { abbr: 'Univ.' },
  Utility: { abbr: 'Util.' },
  Western: { abbr: 'W.' },
}

// ── Plain-English usage guidance (our own words). ────────────────────────────
const usage = {
  full:
    'Full citation. Use the FIRST time you cite a source in a document (or the first time in a new major section, per local rule).',
  short:
    "Short form. Use for a LATER citation to a source you've already cited in full, when another authority has intervened since you last referred to it. Drop the case name to just the first party once the reader knows the case.",
  id:
    'Id. Use ONLY when the immediately preceding citation is to the SAME source. "Id." alone = same source and same page; "Id. at <page>" = same source, different page. If any other authority intervenes, switch to the short form instead.',
  textualVsClause:
    'Placement matters for the case name. In a TEXTUAL SENTENCE (the case name is part of your prose, e.g. the subject of the sentence), spell the words out; only the always-abbreviated common words (Ass’n, Bros., Co., Corp., Inc., Ltd., No., &) are shortened. In a CITATION CLAUSE/SENTENCE (a standalone cite), abbreviate every word covered by the abbreviation table.',
  academicVsPractitioner:
    'Document type changes presentation, not the underlying components. PRACTITIONER documents (briefs, motions, memos — Bluepages) put citations inline in ordinary roman type with the case name italicized or underlined. ACADEMIC documents (law-review articles — Whitepages) put citations in footnotes; in a full footnote cite the case name is not italicized, but it IS italicized in short forms and when used in textual sentences.',
  scotusReporter:
    'For U.S. Supreme Court cases, cite to the U.S. Reports ("U.S.") alone and omit the court from the parenthetical — the reporter already identifies the Court. Do not add the parallel S. Ct. or L. Ed. cites.',
  pinpointReminder:
    'Add a pinpoint page whenever you quote or rely on a specific passage: place it right after the first page, e.g. "576 U.S. 644, 651".',
}

// Fixed templates (documentation of the shape the engine assembles). The engine
// in lib/format.ts assembles these programmatically so spacing/omission edge
// cases (e.g. SCOTUS court omitted) are handled correctly.
const templates = {
  case: {
    full: '{caseName}, {volume} {reporter} {page}[, {pin}] ({court }{year}).',
    short: '{caseNameShort}, {volume} {reporter} at {pin}.',
    id: 'Id.',
    idAt: 'Id. at {pin}.',
  },
}

const rules = {
  version: '1.0.0',
  coverage: 'federal-cases',
  generatedNote:
    'Derived Bluebook FACTS (reporter/court mappings, abbreviations, usage). No verbatim copyrighted text. Example citations are illustrative.',
  reporters,
  reporterCorrections,
  reporterPreference: {
    supreme: scotusReporterPreference,
    circuit: fedReporterPreference,
    district: fedReporterPreference,
    default: fedReporterPreference,
  },
  courts,
  caseNameAbbreviations,
  templates,
  usage,
}

export function buildRules() {
  // Deep copy so callers can't mutate the module-level tables.
  return JSON.parse(JSON.stringify(rules))
}

export function rulesModuleSource(obj) {
  return (
    '// GENERATED by scripts/build-rules.mjs from the same object as data/rules.json.\n' +
    '// Do not edit by hand: edit scripts/build-rules.mjs and re-run it.\n' +
    'export const RULES = ' +
    JSON.stringify(obj, null, 2) +
    '\n'
  )
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const obj = buildRules()
  const jsonPath = resolve(root, 'data/rules.json')
  const modPath = resolve(root, 'lib/rules-data.mjs')
  mkdirSync(dirname(jsonPath), { recursive: true })
  writeFileSync(jsonPath, JSON.stringify(obj, null, 2) + '\n', 'utf8')
  writeFileSync(modPath, rulesModuleSource(obj), 'utf8')
  const courtCount = Object.keys(obj.courts).length
  console.log(
    `[build-rules] wrote data/rules.json and lib/rules-data.mjs\n` +
      `  reporters: ${Object.keys(obj.reporters).length}\n` +
      `  courts: ${courtCount} (1 supreme, 13 circuit, ${courtCount - 14} district)\n` +
      `  case-name abbreviations: ${Object.keys(obj.caseNameAbbreviations).length}`,
  )
}
