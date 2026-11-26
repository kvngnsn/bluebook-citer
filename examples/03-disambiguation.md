# Example 3: several cases share a name

**User:** "Bluebook cite for Authors Guild v. Google, citation clause."

**Claude parses:** case name "Authors Guild v. Google"; placement clause; no pin; document type not stated.

**Claude runs:**

```sh
node bin/cite.mjs "Authors Guild v. Google" --placement clause
```

**Output:**

```text
More than one case matches "Authors Guild v. Google". Re-run with --cluster <id> for the one you mean.

  1. Authors Guild v. Google, Inc. (2015) — 804 F.3d 202
     Court of Appeals for the Second Circuit · cited 113 · --cluster 3124896
  2. Authors Guild, Inc. v. Google Inc. (2013) — 721 F.3d 132
     Court of Appeals for the Second Circuit · cited 14 · --cluster 983661
  3. Authors Guild v. Google Inc. (2011) — 770 F. Supp. 2d 666
     District Court, S.D. New York · cited 12 · --cluster 2476173
  4. Authors Guild, Inc. v. Google Inc. (2013) — 954 F. Supp. 2d 282
     District Court, S.D. New York · cited 6 · --cluster 8726429
  5. Authors Guild v. Google, Inc. (2012) — 282 F.R.D. 384
     District Court, S.D. New York · cited 5 · --cluster 8781589

Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.
```

**Claude asks:** "CourtListener has five different decisions by that name. The most cited is the Second Circuit's 2015 decision (804 F.3d 202). Is that the one, or one of the earlier Second Circuit or S.D.N.Y. decisions?"

**User:** "The 2015 one."

**Claude runs:**

```sh
node bin/cite.mjs --cluster 3124896 --placement clause
```

**Output:**

```text
Authors Guild v. Google, Inc.
CourtListener cluster 3124896 · https://www.courtlistener.com/opinion/3124896/authors-guild-v-google-inc/

Full    Authors Guild v. Google, Inc., 804 F.3d 202 (2d Cir. 2015).
        Full citation. Use the FIRST time you cite a source in a document (or the first time in a new major section, per local rule).
Short   Authors Guild, 804 F.3d at ___.
        Short form. Use for a LATER citation to a source you've already cited in full, when another authority has intervened since you last referred to it. Drop the case name to just the first party once the reader knows the case.
Id.     Id.
        Id. Use ONLY when the immediately preceding citation is to the SAME source. "Id." alone = same source and same page; "Id. at <page>" = same source, different page. If any other authority intervenes, switch to the short form instead.

Components: reporter 804 F.3d 202 (not used: 116 U.S.P.Q. 2d (BNA) 1423, 43 Media L. Rep. (BNA) 2981, 2015 U.S. App. LEXIS 17988, 2015 WL 6079426) · court ca2 -> "2d Cir." · decided 2015-10-16
Doc type: unknown · Placement: clause

Notes:
  - The short form points to a specific page — supply the page you are citing to replace "___".

Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.
```

_Output recorded against CourtListener data fetched on 2026-11-26 (the same records as `test/fixtures/`). `test/cli.test.mjs` re-runs every command here and fails if the output changes._

**Claude replies** with the three forms and says the short form needs the page they cite (it shows `___` until then). Drafting aid only, not legal advice.
