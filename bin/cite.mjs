#!/usr/bin/env node
// bluebook-citer CLI: Bluebook citations for federal cases, with every
// component fetched from CourtListener and assembled by a deterministic
// formatter. Node 18+, no dependencies.

import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCache, defaultCachePath } from '../lib/cache.mjs'
import { createClient, tokenFromEnv } from '../lib/courtlistener.mjs'
import { formatCase } from '../lib/format.mjs'
import { resolveCitation } from '../lib/resolve.mjs'
import { rulesVersion } from '../lib/rules.mjs'

const VERSION = '0.1.0'
const DISCLAIMER =
  'Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.'

const HELP = `bluebook-citer ${VERSION} (rules ${rulesVersion}, federal cases only)

Usage:
  node bin/cite.mjs "<request>" [options]

Examples:
  node bin/cite.mjs "Obergefell v. Hodges, 651"
  node bin/cite.mjs "576 U.S. 644" --pin 651-52 --doc academic
  node bin/cite.mjs "Authors Guild v. Google" --cluster 3124896 --placement textual

Options:
  --pin <pages>        pinpoint page(s), e.g. 651 or 651-52
  --doc <type>         academic | practitioner
  --placement <p>      textual (case name inside a sentence) | clause (standalone cite)
  --name <case name>   case name to search (overrides the free-text guess)
  --citation <cite>    reporter citation to look up, e.g. "576 U.S. 644"
  --cluster <id>       CourtListener cluster id (from a candidate list)
  --components <file>  format components from a JSON file instead of fetching
                       (output is labeled as not fetched from CourtListener)
  --offline            never use the network; local cache only
  --cache <file>       cache file (default: ${defaultCachePath()})
  --no-cache           do not read or write the cache
  --json               machine-readable output
  --markdown           print case names in *italics* (markdown)
  -h, --help           show this help
  --version            print the version

Environment:
  COURTLISTENER_TOKEN    CourtListener API token. Live lookups need it: search,
                         citation lookup and clusters answer 401 without one.
  BLUEBOOK_CITER_CACHE   cache file path (same as --cache)
  COURTLISTENER_BASE_URL API base (default https://www.courtlistener.com/api/rest/v4)

Exit codes:
  0 citation produced   2 more input needed (choose / clarify / not found / unsupported)
  3 no components (network, auth, rate limit, offline miss)   1 usage error
`

const VALUE_FLAGS = new Set(['--pin', '--doc', '--placement', '--name', '--citation', '--cluster', '--components', '--cache'])
const BOOL_FLAGS = new Set(['--offline', '--no-cache', '--json', '--markdown', '-h', '--help', '--version'])

export function parseArgs(argv) {
  const opts = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i]
    let val
    if (a.startsWith('--') && a.includes('=')) {
      ;[a, val] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]
    }
    if (VALUE_FLAGS.has(a)) {
      if (val === undefined) {
        val = argv[++i]
        if (val === undefined) throw new UsageError(`${a} needs a value`)
      }
      opts[a.slice(2)] = val
    } else if (BOOL_FLAGS.has(a)) {
      opts[a.replace(/^-+/, '')] = true
    } else if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      throw new UsageError(`unknown option ${a}`)
    } else {
      opts._.push(a)
    }
  }
  if (opts.doc && !['academic', 'practitioner'].includes(opts.doc)) throw new UsageError('--doc must be academic or practitioner')
  if (opts.placement && !['textual', 'clause'].includes(opts.placement))
    throw new UsageError('--placement must be textual or clause')
  if (opts.cluster && !/^\d+$/.test(opts.cluster)) throw new UsageError('--cluster must be a number')
  return opts
}

class UsageError extends Error {}

const EXIT = { ok: 0, choose: 2, clarify: 2, not_found: 2, unsupported: 2, error: 3 }

function label(kind) {
  return { full: 'Full', short: 'Short', id: 'Id.' }[kind] || kind
}

export function renderText(result, { markdown = false } = {}) {
  const out = []
  if (result.status === 'ok') {
    const c = result.citation
    const src = c.source || {}
    out.push(c.caseName)
    const where = [src.name === 'CourtListener' ? `CourtListener cluster ${src.clusterId}` : `Source: ${src.name}`, src.url]
      .filter(Boolean)
      .join(' · ')
    out.push(where + (result.fromCache ? ' (local cache)' : ''))
    out.push('')
    if (c.variants.length === 0) out.push('No citation could be assembled.')
    for (const v of c.variants) {
      out.push(`${label(v.kind).padEnd(7)} ${markdown ? v.markdown : v.text}`)
      out.push(`        ${v.whenToUse}`)
    }
    out.push('')
    const k = c.components || {}
    const comp = []
    if (k.chosen) comp.push(`reporter ${k.chosen}${k.unused?.length ? ` (not used: ${k.unused.join(', ')})` : ''}`)
    comp.push(`court ${k.courtId || 'unknown'}${k.court ? ` -> "${k.court}"` : k.chosen ? ' (omitted)' : ''}`)
    comp.push(k.dateFiled ? `decided ${k.dateFiled}` : `year ${k.year ?? 'unknown'}`)
    out.push(`Components: ${comp.join(' · ')}`)
    out.push(`Doc type: ${c.docType} · Placement: ${c.placement}`)
    if (c.warnings?.length) {
      out.push('')
      out.push('Notes:')
      for (const w of c.warnings) out.push(`  - ${w}`)
    }
  } else if (result.status === 'choose') {
    out.push(result.message)
    out.push('')
    for (const c of result.candidates) {
      out.push(`  ${c.n}. ${c.caseName}${c.year ? ` (${c.year})` : ''} — ${c.citation || 'no reporter cite'}`)
      const meta = [c.court, c.citeCount != null ? `cited ${c.citeCount}` : null, `--cluster ${c.clusterId}`].filter(Boolean)
      out.push(`     ${meta.join(' · ')}`)
    }
  } else {
    out.push(result.message)
  }
  out.push('')
  out.push(DISCLAIMER)
  return out.join('\n')
}

function loadComponents(file) {
  let obj
  try {
    obj = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new UsageError(`cannot read components file: ${e.message}`)
  }
  if (!obj || typeof obj.caseName !== 'string' || !Array.isArray(obj.citations)) {
    throw new UsageError('components file needs at least "caseName" (string) and "citations" (array of {volume, reporter, page})')
  }
  return {
    clusterId: 0,
    ...obj,
    source: `components file ${file} (not fetched from CourtListener; verify every component)`,
  }
}

/**
 * @param {string[]} argv
 * @param {{ stdout: {write(s: string): void}, stderr: {write(s: string): void}, env: Record<string, string | undefined>, fetch?: typeof fetch }} [io]
 */
export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, env: process.env }) {
  let opts
  try {
    opts = parseArgs(argv)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    io.stderr.write(`error: ${e.message}\n\n${HELP}`)
    return 1
  }
  if (opts.help || opts.h) {
    io.stdout.write(HELP)
    return 0
  }
  if (opts.version) {
    io.stdout.write(`${VERSION}\n`)
    return 0
  }
  const request = opts._.join(' ').trim()
  if (!request && !opts.name && !opts.citation && !opts.cluster && !opts.components) {
    io.stderr.write(`error: give a request, e.g. "Obergefell v. Hodges, 651"\n\n${HELP}`)
    return 1
  }

  let result
  if (opts.components) {
    let c
    try {
      c = loadComponents(opts.components)
    } catch (e) {
      io.stderr.write(`error: ${e.message}\n`)
      return 1
    }
    const citation = formatCase(c, { pinpointPages: opts.pin, docType: opts.doc, placement: opts.placement })
    result = { status: 'ok', message: 'Formatted from a components file.', citation, components: c, fromCache: false, requests: 0 }
  } else {
    const cache = opts['no-cache'] ? null : createCache(opts.cache || defaultCachePath(io.env))
    const client = createClient({
      token: tokenFromEnv(io.env),
      baseUrl: io.env.COURTLISTENER_BASE_URL,
      fetchImpl: io.fetch,
    })
    result = await resolveCitation(request, {
      client,
      cache,
      offline: Boolean(opts.offline),
      pin: opts.pin,
      docType: opts.doc,
      placement: opts.placement,
      caseName: opts.name,
      citation: opts.citation,
      clusterId: opts.cluster ? Number(opts.cluster) : undefined,
    })
    for (const p of cache?.problems || []) io.stderr.write(`warning: ${p}\n`)
  }

  if (opts.json) {
    io.stdout.write(JSON.stringify({ ...result, disclaimer: DISCLAIMER }, null, 2) + '\n')
  } else {
    io.stdout.write(renderText(result, { markdown: Boolean(opts.markdown) }) + '\n')
  }
  return EXIT[result.status] ?? 3
}

function invokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}
if (invokedDirectly()) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`error: ${e?.stack || e}\n`)
      process.exit(3)
    },
  )
}
