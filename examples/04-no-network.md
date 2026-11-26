# Example 4: no network access

<!-- fixture: offline -->

**User:** "Cite Loper Bright Enterprises v. Raimondo for me."

**Claude runs:**

```sh
node bin/cite.mjs "Loper Bright Enterprises v. Raimondo"
```

**Output:**

```text
Could not reach CourtListener (ENOTFOUND). No network access means no components, so no citation was produced.

Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.
```

_Simulated with a fetch that fails with ENOTFOUND, as in a sandbox with no network._

**Claude replies:**

> I can't reach CourtListener from here, so I can't fetch the reporter, page, court or year for *Loper Bright Enterprises v. Raimondo*, and I won't supply them from memory. Options: run the command again where there is network access (with `COURTLISTENER_TOKEN` set), or give me the components from a source you trust and I'll format them with `--components` (the output will be labeled as not fetched from CourtListener).
