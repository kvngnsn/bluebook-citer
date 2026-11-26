// Optional local JSON cache of STRUCTURED case components (never finished
// citation strings). Saves CourtListener requests against its low default
// rate limits. Every method degrades to a no-op if the file can't be read or
// written, so the tool still works without it.
//
// File shape: { "version": 1, "cases": { "<clusterId>": CaseComponents },
//               "index": { "<lookup key>": <clusterId> } }

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export function defaultCachePath(env = process.env) {
  if (env.BLUEBOOK_CITER_CACHE) return env.BLUEBOOK_CITER_CACHE
  const base = env.XDG_CACHE_HOME || join(homedir(), '.cache')
  return join(base, 'bluebook-citer', 'cache.json')
}

export function normalizeKey(s) {
  return String(s).toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
}

function emptyData() {
  return { version: 1, cases: {}, index: {} }
}

/**
 * @param {string | null} path  null = in-memory only (nothing persisted)
 */
export function createCache(path) {
  let data = emptyData()
  let dirty = false
  const problems = []

  if (path) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      if (parsed && parsed.version === 1 && parsed.cases && parsed.index) data = parsed
    } catch (e) {
      if (e?.code !== 'ENOENT') problems.push(`cache unreadable (${e?.message || e}); starting empty`)
    }
  }

  return {
    path,
    problems,
    getByClusterId(clusterId) {
      const c = data.cases[String(clusterId)]
      return c ? { ...c, citations: [...(c.citations || [])] } : null
    },
    getByKey(key) {
      const id = data.index[normalizeKey(key)]
      return id != null ? this.getByClusterId(id) : null
    },
    /** Upsert a case and index it under lookup keys (name / citation). */
    putCase(c, keys = []) {
      data.cases[String(c.clusterId)] = c
      for (const k of keys) if (k) data.index[normalizeKey(k)] = c.clusterId
      dirty = true
    },
    save() {
      if (!path || !dirty) return
      try {
        mkdirSync(dirname(path), { recursive: true })
        const tmp = `${path}.${process.pid}.tmp`
        writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
        renameSync(tmp, path)
        dirty = false
      } catch (e) {
        problems.push(`cache not saved (${e?.message || e})`)
      }
    },
  }
}
