// Deterministic formatter: ported from the source app's offline smoke test,
// plus new cases. No network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { abbreviateName, formatCase, normalizePin } from '../lib/format.mjs'

const v = (c, opts, kind, field = 'text') => formatCase(c, opts).variants.find((x) => x.kind === kind)[field]
const warnings = (c, opts = {}) => formatCase(c, opts).warnings.join('\n')

const obergefell = {
  clusterId: 2812209,
  caseName: 'Obergefell v. Hodges',
  caseNameShort: 'Obergefell',
  citations: [
    { volume: '192', reporter: 'L. Ed. 2d', page: '609' },
    { volume: '135', reporter: 'S. Ct.', page: '2584' },
    { volume: '2015', reporter: 'U.S. LEXIS', page: '4250' },
    { volume: '576', reporter: 'U.S.', page: '644' },
  ],
  courtId: 'scotus',
  dateFiled: '2015-06-26',
  year: 2015,
  source: 'courtlistener',
}

const microsoft = {
  clusterId: 185418,
  caseName: 'United States v. Microsoft Corp.',
  citations: [
    { volume: '253', reporter: 'F.3d', page: '34' },
    { volume: '346', reporter: 'U.S. App. D.C.', page: '330' },
  ],
  courtId: 'cadc',
  year: 2001,
  source: 'courtlistener',
}

const mfg = {
  clusterId: 3,
  caseName: 'Smith Manufacturing Company v. Jones',
  citations: [{ volume: '12', reporter: 'F. Supp. 3d', page: '345' }],
  courtId: 'vaed',
  year: 2018,
  source: 'courtlistener',
}

test('SCOTUS: U.S. Reports preferred over S. Ct. and L. Ed.; court omitted', () => {
  assert.equal(v(obergefell, {}, 'full'), 'Obergefell v. Hodges, 576 U.S. 644 (2015).')
  assert.equal(v(obergefell, { pinpointPages: '651' }, 'full'), 'Obergefell v. Hodges, 576 U.S. 644, 651 (2015).')
  assert.equal(v(obergefell, { pinpointPages: '651' }, 'short'), 'Obergefell, 576 U.S. at 651.')
  assert.equal(v(obergefell, { pinpointPages: '651' }, 'id'), 'Id. at 651.')
  assert.equal(v(obergefell, {}, 'id'), 'Id.')
  assert.match(warnings(obergefell), /cite to the U\.S\. Reports/)
})

test('SCOTUS without a U.S. cite falls back to S. Ct. (still no court) and says so', () => {
  const c = { ...obergefell, citations: obergefell.citations.filter((x) => x.reporter !== 'U.S.') }
  assert.equal(v(c, {}, 'full'), 'Obergefell v. Hodges, 135 S. Ct. 2584 (2015).')
  assert.match(warnings(c), /No U\.S\. Reports cite/)
  assert.doesNotMatch(warnings(c), /cite to the U\.S\. Reports \("U\.S\."\) alone/)
})

test('S. Ct. cite with no court id still omits the court (reporter identifies it)', () => {
  const c = { ...obergefell, courtId: undefined, citations: [{ volume: '135', reporter: 'S. Ct.', page: '2584' }] }
  assert.equal(v(c, {}, 'full'), 'Obergefell v. Hodges, 135 S. Ct. 2584 (2015).')
  assert.doesNotMatch(warnings(c), /No court was found/)
})

test('short form without a pin leaves a blank and warns', () => {
  assert.equal(v(obergefell, {}, 'short'), 'Obergefell, 576 U.S. at ___.')
  assert.match(warnings(obergefell), /replace "___"/)
})

test('circuit court parenthetical from the court table', () => {
  assert.equal(v(microsoft, {}, 'full'), 'United States v. Microsoft Corp., 253 F.3d 34 (D.C. Cir. 2001).')
  assert.equal(v(microsoft, { pinpointPages: '50-51' }, 'short'), 'United States, 253 F.3d at 50-51.')
  assert.match(warnings(microsoft), /short-form name "United States" is a common litigant/)
})

test('district court + Table 6: clause abbreviates all covered words, textual only the always-words', () => {
  assert.equal(v(mfg, { placement: 'clause' }, 'full'), 'Smith Mfg. Co. v. Jones, 12 F. Supp. 3d 345 (E.D. Va. 2018).')
  assert.equal(v(mfg, { placement: 'textual' }, 'full'), 'Smith Manufacturing Co. v. Jones, 12 F. Supp. 3d 345 (E.D. Va. 2018).')
  // unknown placement behaves like a citation clause and explains the choice
  assert.equal(v(mfg, {}, 'full'), 'Smith Mfg. Co. v. Jones, 12 F. Supp. 3d 345 (E.D. Va. 2018).')
  assert.match(warnings(mfg), /TEXTUAL SENTENCE/)
})

test('Table 6 on real case names', () => {
  assert.equal(abbreviateName('Brown v. Board of Education', 'clause'), 'Brown v. Bd. of Educ.')
  assert.equal(abbreviateName('Brown v. Board of Education', 'textual'), 'Brown v. Board of Education')
  assert.equal(abbreviateName('Loper Bright Enterprises v. Raimondo', 'clause'), 'Loper Bright Enters. v. Raimondo')
  assert.equal(abbreviateName('Sullivan and Cromwell v. Doe', 'textual'), 'Sullivan & Cromwell v. Doe')
  assert.equal(abbreviateName('American Insurance Association v. Garamendi', 'clause'), "Am. Ins. Ass'n v. Garamendi")
  assert.equal(abbreviateName('American Insurance Association v. Garamendi', 'textual'), "American Insurance Ass'n v. Garamendi")
  // words already abbreviated, and punctuation around words, are handled
  assert.equal(abbreviateName('Acme Company, Inc. v. Roe', 'clause'), 'Acme Co., Inc. v. Roe')
})

test('court fallback to the CourtListener string for an unmapped court', () => {
  const guam = {
    clusterId: 4,
    caseName: 'Doe v. Roe',
    citations: [{ volume: '1', reporter: 'F. Supp. 3d', page: '2' }],
    courtId: 'gud',
    courtCitationString: 'D. Guam',
    year: 2020,
  }
  assert.equal(v(guam, {}, 'full'), 'Doe v. Roe, 1 F. Supp. 3d 2 (D. Guam 2020).')
  assert.match(warnings(guam), /came from CourtListener's data/)
})

test('NY App. Div. first series reporter correction is carried through', () => {
  const appDiv = {
    clusterId: 9,
    caseName: 'Adams v. Bullock',
    citations: [{ volume: '188', reporter: 'App. Div.', page: '948' }],
    courtId: 'nyappdiv',
    courtCitationString: 'N.Y. App. Div.',
    year: 1919,
  }
  assert.equal(v(appDiv, {}, 'full'), 'Adams v. Bullock, 188 App. Div. 948 (N.Y. App. Div. 1919).')
  assert.match(warnings(appDiv), /outside the encoded federal tables/)
})

test('academic vs practitioner italics (markdown)', () => {
  assert.equal(v(obergefell, { docType: 'practitioner' }, 'full', 'markdown'), '*Obergefell v. Hodges*, 576 U.S. 644 (2015).')
  assert.equal(v(obergefell, { docType: 'academic' }, 'full', 'markdown'), 'Obergefell v. Hodges, 576 U.S. 644 (2015).')
  assert.equal(
    v(obergefell, { docType: 'academic', placement: 'textual' }, 'full', 'markdown'),
    '*Obergefell v. Hodges*, 576 U.S. 644 (2015).',
  )
  assert.equal(v(obergefell, { docType: 'academic', pinpointPages: '651' }, 'short', 'markdown'), '*Obergefell*, 576 U.S. at 651.')
  assert.equal(v(obergefell, { pinpointPages: '651' }, 'id', 'markdown'), '*Id.* at 651.')
})

test('missing court on a lower-court case is flagged, not invented', () => {
  const c = { ...microsoft, courtId: undefined }
  assert.equal(v(c, {}, 'full'), 'United States v. Microsoft Corp., 253 F.3d 34 (2001).')
  assert.match(warnings(c), /No court was found/)
})

test('reporter outside the encoded table is flagged', () => {
  const frd = {
    clusterId: 8781589,
    caseName: 'Authors Guild v. Google, Inc.',
    citations: [
      { volume: '282', reporter: 'F.R.D.', page: '384' },
      { volume: '2012', reporter: 'WL', page: '1951790' },
    ],
    courtId: 'nysd',
    year: 2012,
  }
  assert.equal(v(frd, {}, 'full'), 'Authors Guild v. Google, Inc., 282 F.R.D. 384 (S.D.N.Y. 2012).')
  assert.match(warnings(frd), /Reporter "F\.R\.D\." is not in the encoded federal reporter table/)
})

test('no reporter citation -> no variants, explicit warning', () => {
  const r = formatCase({ clusterId: 984033, caseName: 'Authors Guild Inc. v. Google Inc.', citations: [], courtId: 'ca2', year: 2013 })
  assert.equal(r.variants.length, 0)
  assert.match(r.warnings[0], /No reporter citation/)
})

test('missing year is flagged', () => {
  assert.match(warnings({ ...microsoft, year: undefined }), /No decision year/)
})

test('components summary records what was chosen and what was not', () => {
  const r = formatCase(obergefell, {})
  assert.equal(r.components.chosen, '576 U.S. 644')
  assert.deepEqual(r.components.unused, ['192 L. Ed. 2d 609', '135 S. Ct. 2584', '2015 U.S. LEXIS 4250'])
  assert.equal(r.source.url, undefined)
})

test('normalizePin strips "at", "p.", "page"', () => {
  assert.equal(normalizePin('at 651'), '651')
  assert.equal(normalizePin('pp. 651-52'), '651-52')
  assert.equal(normalizePin(' page 7 '), '7')
  assert.equal(normalizePin(undefined), '')
})
