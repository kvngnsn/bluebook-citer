// Citation-string parsing (ported from the source smoke test + new cases).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanCaseName, looksLikeCitation, normalizeReporter, parseCitationString, yearFromDate } from '../lib/citation.mjs'

test('parses volume / multi-token reporter / page', () => {
  assert.deepEqual(parseCitationString('123 F. Supp. 3d 456'), { volume: '123', reporter: 'F. Supp. 3d', page: '456' })
  assert.deepEqual(parseCitationString('576 U.S. 644'), { volume: '576', reporter: 'U.S.', page: '644' })
  assert.deepEqual(parseCitationString('45 F.4th 359'), { volume: '45', reporter: 'F.4th', page: '359' })
  assert.deepEqual(parseCitationString('192 L. Ed. 2d 609'), { volume: '192', reporter: 'L. Ed. 2d', page: '609' })
  assert.deepEqual(parseCitationString('346 U.S. App. D.C. 330'), { volume: '346', reporter: 'U.S. App. D.C.', page: '330' })
})

test('drops a trailing parenthetical and pin', () => {
  assert.deepEqual(parseCitationString('253 F.3d 34, 50 (D.C. Cir. 2001)'), { volume: '253', reporter: 'F.3d', page: '34' })
})

test('unparseable strings return null', () => {
  assert.equal(parseCitationString('116 U.S.P.Q. 2d (BNA) 1423'), null)
  assert.equal(parseCitationString('Obergefell v. Hodges'), null)
  assert.equal(parseCitationString(''), null)
})

test('reporter normalization and the NY App. Div. correction', () => {
  assert.equal(normalizeReporter('U. S.'), 'U.S.')
  assert.equal(normalizeReporter('S.Ct.'), 'S. Ct.')
  assert.equal(normalizeReporter('L.Ed.2d'), 'L. Ed. 2d')
  assert.equal(normalizeReporter('A.D.'), 'App. Div.')
  assert.equal(normalizeReporter('A.D.2d'), 'A.D.2d')
  assert.equal(normalizeReporter('A.D.3d'), 'A.D.3d')
  assert.deepEqual(parseCitationString('188 A.D. 948'), { volume: '188', reporter: 'App. Div.', page: '948' })
})

test('looksLikeCitation, cleanCaseName, yearFromDate', () => {
  assert.equal(looksLikeCitation('576 U.S. 644'), true)
  assert.equal(looksLikeCitation('Obergefell v. Hodges, 651'), false)
  assert.equal(cleanCaseName('Adams v. . Bullock'), 'Adams v. Bullock')
  assert.equal(cleanCaseName('  Doe   v.  Roe , Inc.'), 'Doe v. Roe, Inc.')
  assert.equal(yearFromDate('2015-06-26'), 2015)
  assert.equal(yearFromDate(undefined), undefined)
})
