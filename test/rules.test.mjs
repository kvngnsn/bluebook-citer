// data/rules.json, lib/rules-data.mjs and docs/formatter.js must all match
// their generators, and the data must still be the ported source data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { RULES } from '../lib/rules-data.mjs'
import { buildRules, rulesModuleSource } from '../scripts/build-rules.mjs'
import { bundleFormatter } from '../scripts/build-docs.mjs'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('data/rules.json and lib/rules-data.mjs match scripts/build-rules.mjs', () => {
  const built = buildRules()
  assert.deepEqual(JSON.parse(read('data/rules.json')), built)
  assert.deepEqual(RULES, built)
  assert.equal(read('lib/rules-data.mjs'), rulesModuleSource(built))
})

test('ported rules: counts and key facts', () => {
  assert.equal(RULES.coverage, 'federal-cases')
  assert.equal(Object.keys(RULES.reporters).length, 11)
  assert.equal(Object.keys(RULES.courts).length, 74)
  assert.equal(Object.keys(RULES.caseNameAbbreviations).length, 97)
  assert.deepEqual(RULES.reporterPreference.supreme, ['U.S.', 'S. Ct.', 'L. Ed. 2d', 'L. Ed.'])
  assert.equal(RULES.courts.scotus.omitInParenthetical, true)
  assert.equal(RULES.courts.cadc.bluebook, 'D.C. Cir.')
  assert.equal(RULES.reporterCorrections['A.D.'], 'App. Div.')
  const always = Object.entries(RULES.caseNameAbbreviations)
    .filter(([, r]) => r.always)
    .map(([, r]) => r.abbr)
    .sort()
  assert.deepEqual(always, ['&', "Ass'n", 'Bros.', 'Co.', 'Corp.', 'Inc.', 'Ltd.', 'No.'])
})

test('docs/formatter.js is the current bundle of lib/ and behaves like lib/', async () => {
  assert.equal(read('docs/formatter.js'), bundleFormatter())
  const vm = await import('node:vm')
  const ctx = { globalThis: {} }
  ctx.globalThis = ctx
  vm.runInNewContext(read('docs/formatter.js'), ctx)
  const { formatCase } = await import('../lib/format.mjs')
  const c = { clusterId: 1, caseName: 'Doe v. Roe', citations: [{ volume: '999', reporter: 'F.4th', page: '10' }], courtId: 'ca4', year: 2025 }
  const opts = { pinpointPages: '14-15', placement: 'clause' }
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.BluebookFormatter.formatCase(c, opts))), JSON.parse(JSON.stringify(formatCase(c, opts))))
})
