---
name: bluebook-citer
description: Produces Bluebook citations for U.S. federal court cases (full citation, short form, and id.) by fetching every reporter, volume, page, court and year from CourtListener and assembling them with a deterministic formatter, never from memory. Use when the user asks to "Bluebook cite" a case, wants the full cite, short form or "id." for a case, asks for a pin cite to a page, or needs a federal case citation formatted for a brief, memo, or law review footnote.
---

# Bluebook Citer

**Rule zero.** Never write a reporter, volume, page, court or year from memory, not even for a famous case. Every one of those components must come from `bin/cite.mjs` output, which gets them from CourtListener. If the CLI cannot fetch them, say so and stop. Do not guess.

Scope: federal cases (Supreme Court, courts of appeals, district courts). Statutes, regulations, secondary sources and full state-court rules are not encoded. Say so when asked for them.

## Setup check

- Run the CLI from this skill's folder: `node <skill-dir>/bin/cite.mjs ...` (Node 18+, no install step).
- Live lookups need `COURTLISTENER_TOKEN` in the environment. As of Nov 2026, CourtListener's search, citation-lookup and cluster endpoints refuse anonymous requests. If the CLI reports an auth error, tell the user to create a free CourtListener account, copy the API token from their profile, and `export COURTLISTENER_TOKEN=...`.
- Default free limits are low: 5 requests/minute, 50/hour, 125/day. One citation usually costs 1 request (2 for a lower-court case found by citation). The local cache (`~/.cache/bluebook-citer/cache.json`) makes repeats free.

## Workflow

### 1. Parse the request yourself

Extract only what the user means. Do not add components.

| Field | Look for | Flag |
|---|---|---|
| Case | party names ("Obergefell v. Hodges"), or a reporter cite ("576 U.S. 644") | first argument, or `--citation "576 U.S. 644"` |
| Pin page(s) | "page 651", "at 651-52", "pin 12" | `--pin 651` |
| Document type | law review, journal, footnote, seminar paper = academic; brief, motion, memo, filing = practitioner | `--doc academic` or `--doc practitioner` |
| Placement | case name is part of the user's sentence = textual; standalone cite = clause | `--placement textual` or `--placement clause` |
| Later cite | "short form", "id.", "subsequent cite" | rerun with `--cluster <id>` from the earlier result |

- If the case cannot be identified at all, ask one question (party names or a cite). Do not ask about document type or placement up front. Run with what you have and offer to redo it.
- For a vague description ("that school desegregation case"), you may turn it into a likely case name to search. Show the user which case CourtListener matched before relying on it.

### 2. Run the CLI

```sh
node bin/cite.mjs "<case name>" [--citation "<vol reporter page>"] [--pin <pages>] \
  [--doc academic|practitioner] [--placement textual|clause] --markdown
```

- Use `--markdown` so case names come back with `*italics*` ready for chat. Use `--json` when you need fields (for example `components.clusterId`).
- If the user gave both a name and a cite, pass both. The cite is looked up first; if CourtListener does not know it, the name is searched and the output warns that the cite did not match.

### 3. Act on the result

| Exit code | Meaning | Do this |
|---|---|---|
| 0 | Citation produced | Relay it (step 4). |
| 2 + candidate list | Several cases match | Show the candidates (name, year, court, cite, citation count) and ask which one. Rerun with `--cluster <id>`. Pick one yourself only if the user's own details (court, year or cite) match exactly one candidate. |
| 2, no list | Not found, unsupported, or unclear | Relay the message; ask for full party names or a reporter cite. |
| 3 | No components (no network, auth, rate limit, offline cache miss) | Say you could not fetch the components and quote the CLI's message. Offer: set the token, retry in a minute (rate limit), or format components the user supplies with `--components`. Never fill the gap from memory. |

### 4. Relay the citations

Use `templates/reply.md`. For each of Full, Short and Id.: the citation exactly as the CLI printed it, then the one-line "when to use".

- Copy reporter, volume, page, court and year verbatim. Do not "correct" them. If something looks wrong, say so and point the user to the CourtListener link in the output.
- Include the CLI's notes that ask the user to verify something. Skip the generic placement/doc-type notes once the user has answered those questions.
- Edits you may make, each labeled as your edit:
  - The CLI flags a short-form name that is a common litigant ("United States", "State", "People", "In re ..."). Suggest the distinctive party from the CourtListener caption instead (for example *Microsoft*, 253 F.3d at 50-51) and ask the user to confirm.
  - A word in the case name is not in the encoded abbreviation table but may need a Table 6 abbreviation in a citation clause. Point it out as "check Table 6"; do not silently change the name.
- End with: "Drafting aid only, not legal advice. Verify against the reporter and the current Bluebook before filing."

### 5. Follow-ups

- Short form or id. for a case already resolved in this conversation: rerun with `--cluster <id>` (from the earlier output) and the new `--pin`. The cache makes this free.
- New document type or placement: rerun the same command with the new flag.
- The user gives components from their own source (for example a printed reporter): write them to a JSON file and run `--components <file>`. Keep the CLI's "not fetched from CourtListener" label in your reply. Never write a components file from your own memory.

## References

- `references/bluebook-rules.md`: the rules the formatter encodes, their limits, and entries to verify.
- `references/courtlistener.md`: endpoints, token, rate limits, cache, and how fields are mapped.
- `examples/`: worked conversations with exact CLI output (name + pin, cite + lower court, disambiguation, no network).
