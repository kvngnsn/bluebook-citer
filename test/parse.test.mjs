// Heuristic request parser (fallback when Claude does not pass explicit flags).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRequest } from '../lib/parse.mjs'

const pick = (s, ...keys) => {
  const r = parseRequest(s)
  return Object.fromEntries(keys.map((k) => [k, r[k]]))
}

test('case name with a trailing bare pin', () => {
  assert.deepEqual(pick('Obergefell v. Hodges, 651', 'caseName', 'pinpointPages', 'citationGuess'), {
    caseName: 'Obergefell v. Hodges',
    pinpointPages: '651',
    citationGuess: undefined,
  })
})

test('"page N" / "at N" pins, before or after the name', () => {
  assert.deepEqual(pick('page 678 of Ashcroft v. Iqbal', 'caseName', 'pinpointPages'), { caseName: 'Ashcroft v. Iqbal', pinpointPages: '678' })
  assert.deepEqual(pick('Obergefell, at 651', 'caseName', 'pinpointPages'), { caseName: 'Obergefell', pinpointPages: '651' })
  assert.deepEqual(pick('short form for Obergefell, 651, 655', 'caseName', 'pinpointPages', 'isShortFormContext'), {
    caseName: 'Obergefell',
    pinpointPages: '651, 655',
    isShortFormContext: true,
  })
})

test('embedded reporter citation with pin and pasted parenthetical', () => {
  assert.deepEqual(pick('Obergefell v. Hodges, 576 U.S. 644, 651 (2015)', 'caseName', 'citationGuess', 'pinpointPages'), {
    caseName: 'Obergefell v. Hodges',
    citationGuess: '576 U.S. 644',
    pinpointPages: '651',
  })
  assert.deepEqual(pick('123 F. Supp. 3d 456, at 460-61', 'caseName', 'citationGuess', 'pinpointPages'), {
    caseName: undefined,
    citationGuess: '123 F. Supp. 3d 456',
    pinpointPages: '460-61',
  })
  assert.equal(parseRequest('Local 28 of Sheet Metal Workers v. EEOC, 478 U.S. 421').citationGuess, '478 U.S. 421')
})

test('document type and placement keywords are read and stripped from the name', () => {
  assert.deepEqual(pick('Obergefell v. Hodges page 651 for a brief', 'caseName', 'pinpointPages', 'docType'), {
    caseName: 'Obergefell v. Hodges',
    pinpointPages: '651',
    docType: 'practitioner',
  })
  assert.deepEqual(pick('cite Brown v. Board of Education in a law review footnote', 'caseName', 'docType'), {
    caseName: 'Brown v. Board of Education',
    docType: 'academic',
  })
  assert.deepEqual(
    pick('Give me the bluebook citation for United States v. Microsoft Corp. at 50-51, textual sentence', 'caseName', 'pinpointPages', 'placement'),
    { caseName: 'United States v. Microsoft Corp.', pinpointPages: '50-51', placement: 'textual' },
  )
  assert.equal(parseRequest('Loper Bright Enterprises v. Raimondo, 603 U.S. 369, 412 as a citation clause').placement, 'clause')
})

test('party names that start like filler words survive', () => {
  assert.equal(parseRequest('Tolan v. Cotton').caseName, 'Tolan v. Cotton')
  assert.equal(parseRequest('Forbes v. Napolitano').caseName, 'Forbes v. Napolitano')
  assert.equal(parseRequest('Citizens United v. FEC').caseName, 'Citizens United v. FEC')
  assert.equal(parseRequest("Idaho v. Coeur d'Alene Tribe").caseName, "Idaho v. Coeur d'Alene Tribe")
  assert.equal(parseRequest('Wall Street Journal v. Roe').docType, 'unknown')
})

test('vague input becomes a name guess; statutes and empty input are flagged', () => {
  assert.equal(parseRequest('that brown school case').caseName, 'brown school')
  assert.equal(parseRequest('42 U.S.C. § 1983').sourceType, 'statute')
  const empty = parseRequest('')
  assert.equal(empty.needsClarification, true)
  const idOnly = parseRequest('id.')
  assert.equal(idOnly.needsClarification, true)
  assert.equal(idOnly.isShortFormContext, true)
})

test('pasted parenthetical after a bare name is dropped', () => {
  assert.equal(parseRequest('Smith Manufacturing Company v. Jones (E.D. Va. 2018)').caseName, 'Smith Manufacturing Company v. Jones')
})
