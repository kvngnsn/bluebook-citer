# CourtListener access

Checked against CourtListener's REST v4 documentation and live responses on 2026-11-26. CourtListener changes its access rules from time to time, so check its API help pages if something stops working.

## Token

- Set `COURTLISTENER_TOKEN` (the CLI also accepts `COURTLISTENER_API_TOKEN` or `COURTLISTENER_API_KEY`). It is sent as `Authorization: Token <token>`.
- Get one with a free account on courtlistener.com; the token is on your profile's API page.
- Without a token, the endpoints this tool needs refused requests when tested on 2026-11-26: `GET /search/`, `GET /clusters/{id}/` and `POST /citation-lookup/` answered 401. Node's built-in `fetch` sometimes gets a 405 "Human Verification" page instead. The CLI reports both as "token needed" and produces no citation.

## Limits (free account defaults, from CourtListener's docs)

- 5 requests per minute, 50 per hour, 125 per day.
- Citation lookup: at most 60 valid citations per minute, 250 citations per request, 64,000 characters of text per request.
- A 429 answer means you hit a limit. The CLI says so and stops; wait and retry.

## Requests per citation

| Request | Endpoint | Calls |
|---|---|---|
| Case name | `GET /search/?q=caseName:(...)&type=o`, plus a full-text search only if that finds nothing | 1 (rarely 2) |
| Reporter cite | `POST /citation-lookup/` with `volume`, `reporter`, `page` | 1 |
| Lower-court case found by cite or `--cluster` | `GET /dockets/{id}/?fields=court_id,court` (clusters carry no court) | +1 |
| `--cluster <id>` not in the cache | `GET /clusters/{id}/` | 1 |

Repeats are served from the local cache with no request.

## Cache

- Default file: `~/.cache/bluebook-citer/cache.json` (or `$XDG_CACHE_HOME/bluebook-citer/cache.json`). Change it with `--cache <file>` or `BLUEBOOK_CITER_CACHE`; turn it off with `--no-cache`.
- It stores structured components (case name, citations, court id, date, cluster id, URL), never finished citation strings. Entries are keyed by citation ("576 U.S. 644") and by case name, but only when the name matched one case without a choice.
- Candidates shown in a "choose" list are cached by citation, so the follow-up `--cluster <id>` usually costs nothing.
- `--offline` reads only the cache. A cache miss is reported as an error; nothing is guessed.
- Entries do not expire. Delete the file to refresh.

## Field mapping

| Component | Search result field | Cluster / citation-lookup field |
|---|---|---|
| Case name | `caseName` | `case_name` (else `case_name_full`) |
| Short name | (none) | `case_name_short` (often empty) |
| Citations | `citation` (strings like "576 U.S. 644", parsed) | `citations[]` objects `{volume, reporter, page, type}` |
| Court id | `court_id` | none on the cluster; from the docket's `court_id` |
| Court string fallback | `court_citation_string` | none |
| Year | `dateFiled` (first 4 digits) | `date_filed` |
| Citation count (ranking) | `citeCount` | `citation_count` |

Name results are ranked as follows: clusters with the same name, year and court are collapsed into the most-cited one (the merits opinion beats procedural orders). The rest are sorted by citation count. If exactly one result has the same name as the request (ignoring case, periods and commas), it is used. Otherwise the CLI lists up to 5 candidates.
