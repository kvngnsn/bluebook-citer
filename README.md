# bluebook-citer

Bluebook citations for U.S. federal cases (full cite, short form, *id.*) in which every reporter, page, court and year comes from CourtListener and a deterministic formatter, never from a language model's memory.

## What it does

- **Claude skill** (`SKILL.md`): Claude reads your request (case name, pin page, brief vs. law review, sentence vs. citation clause), runs the CLI, and relays the result. If the CLI can't reach CourtListener, Claude says so and does not guess.
- **Node CLI** (`bin/cite.mjs`): Node 18+, no dependencies, no build step. Prints full / short / id. forms, each with a note on when to use it, plus warnings for anything to verify.
- **Deterministic formatter** (`lib/format.mjs` + `data/rules.json`):
  - reporter preference (U.S. > S. Ct. > L. Ed. for the Supreme Court; F.4th ... F. Supp. for lower courts)
  - court parentheticals for 13 circuits and 60 district courts
  - Table 6 case-name abbreviations (97 words), different for a citation clause and a textual sentence
  - pin cites, short forms and *id.*, with practitioner vs. academic typeface
- **Disambiguation:** when several decisions share a name, the CLI lists them (court, year, cite, citation count) and you pick one with `--cluster <id>`.
- **Offline demo** of the formatter only (`docs/`), using fictional examples: https://kvngnsn.github.io/bluebook-citer/

## Quick start

```sh
git clone https://github.com/kvngnsn/bluebook-citer ~/.claude/skills/bluebook-citer
export COURTLISTENER_TOKEN=...   # free account at courtlistener.com
node ~/.claude/skills/bluebook-citer/bin/cite.mjs "Obergefell v. Hodges, 651"
```

```text
Obergefell v. Hodges
CourtListener cluster 2812209 · https://www.courtlistener.com/opinion/2812209/obergefell-v-hodges/

Full    Obergefell v. Hodges, 576 U.S. 644, 651 (2015).
Short   Obergefell, 576 U.S. at 651.
Id.     Id. at 651.
...
```

The skill is then available to Claude Code as `bluebook-citer`. Ask something like "Bluebook cite for Obergefell v. Hodges at 651, for a brief."

More CLI examples:

```sh
node bin/cite.mjs "576 U.S. 644" --pin 651-52 --doc academic
node bin/cite.mjs --citation "253 F.3d 34" --pin 50 --placement textual --markdown
node bin/cite.mjs "Authors Guild v. Google"            # lists candidates (exit 2)
node bin/cite.mjs --cluster 3124896 --placement clause  # pick one
node bin/cite.mjs --help
```

Exit codes: `0` citation produced, `2` more input needed (choose / not found / unsupported), `3` no components (network, token, rate limit, offline cache miss), `1` usage error. Add `--json` for machine-readable output.

## How it works

1. **Parse:** in the skill, Claude extracts the case, pin, document type and placement and passes them as flags. Run directly, the CLI uses a heuristic parser (`lib/parse.mjs`) ported from the source app's fallback parser.
2. **Fetch:** local JSON cache first, then CourtListener: name search on the `caseName` field, or eyecite-backed citation lookup. Near-duplicate clusters (same name, year and court) collapse into the most-cited one; the rest are ranked by citation count. Lower-court clusters get their court from the docket.
3. **Format:** `lib/format.mjs` assembles the three forms from the structured components and `data/rules.json`. This is the trust boundary: no model output reaches a reporter, page, court or year.

Details: [references/bluebook-rules.md](references/bluebook-rules.md) (what is encoded and what is not) and [references/courtlistener.md](references/courtlistener.md) (endpoints, token, limits, cache). Worked conversations with exact output: [examples/](examples/).

## CourtListener token and limits

- As of Nov 2026, CourtListener's search, cluster and citation-lookup endpoints refuse anonymous requests, so live lookups need `COURTLISTENER_TOKEN`. Without it, the CLI still works from its cache (`--offline`) or from a components file you supply (`--components file.json`, labeled as not fetched from CourtListener).
- Free accounts default to 5 requests/minute, 50/hour, 125/day; citation lookup also caps at 60 citations/minute. A citation usually costs 1 request (2 for a lower-court case found by citation). Repeats come from the cache at `~/.cache/bluebook-citer/cache.json`.
- The live path was checked up to CourtListener's auth layer, since no token was available where this was built. The tests use CourtListener records recorded on 2026-11-26 (see `test/fixtures/`).

## Limits and "verify" notes

- **Federal cases only.** Statutes, regulations and secondary sources are out of scope. State courts get a CourtListener court string and a warning; state reporter rules are not encoded.
- **Partial tables.** The court table covers 74 courts and the abbreviation table 97 words. Words not in the table are left unabbreviated. **Verify:** three entries ported from the source may differ from the current edition (`Securities` → `Secs.`, `Pharmaceuticals` → `Pharm.`, `Bureau` → `Bur.`).
- **Not encoded:** case history, explanatory parentheticals, signals, supra, "The" trimming, docket numbers and exact dates for unreported opinions, and range shortening for pins.
- **Short-form names:** if the short name is a common litigant ("United States"), the CLI warns but does not pick the other party.
- **Rules data as of the AttorneyOS snapshot, Nov 2026.** Check every output against the current Bluebook and the reporter.

## Tests

```sh
npm test        # = node --test test/*.test.mjs   (61 tests, no network)
```

The tests cover the formatter, the citation and request parsers, the CourtListener field mapping and error handling, the full pipeline against recorded fixtures, the CLI, and the worked examples (each example's output must match a real run). They also check that `data/rules.json`, `lib/rules-data.mjs` and `docs/formatter.js` are in sync with their generators. After editing rules or formatter code, run `npm run build`.

## Repo layout

```text
SKILL.md                 skill workflow (Claude parses, CLI fetches + formats)
bin/cite.mjs             CLI
lib/                     format, parse, citation, courtlistener, resolve, cache, rules
data/rules.json          Bluebook facts (generated by scripts/build-rules.mjs)
references/              encoded rules + CourtListener notes
templates/reply.md       reply template for the skill
examples/                worked conversations with exact CLI output
docs/                    offline formatter demo (GitHub Pages)
test/                    node:test suites + recorded fixtures
```

Extracted from AttorneyOS, a Virginia personal-injury litigation app (2025–2026).

## Disclaimer

Not legal advice. Outputs are drafts for attorney review. Verify every citation against official sources (the reporter and the current edition of The Bluebook) before filing or publishing. The Bluebook is a trademark of its publishers; this project is not affiliated with them. `data/rules.json` encodes citation formats and abbreviations as facts in its own structure and words, with no verbatim Bluebook text.

## License

MIT. Copyright (c) 2026 kvngnsn. See [LICENSE](LICENSE).
