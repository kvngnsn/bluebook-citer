# Example 1: case name + pin page, for a brief

**User:** "I need the Bluebook cite for Obergefell v. Hodges, page 651. It's for a brief."

**Claude parses (no components):** case name "Obergefell v. Hodges"; pin 651; document type practitioner (a brief); placement not stated.

**Claude runs:**

```sh
node bin/cite.mjs "Obergefell v. Hodges" --pin 651 --doc practitioner --markdown
```

**Output:**

```text
Obergefell v. Hodges
CourtListener cluster 2812209 · https://www.courtlistener.com/opinion/2812209/obergefell-v-hodges/

Full    *Obergefell v. Hodges*, 576 U.S. 644, 651 (2015).
        Full citation. Use the FIRST time you cite a source in a document (or the first time in a new major section, per local rule).
Short   *Obergefell*, 576 U.S. at 651.
        Short form. Use for a LATER citation to a source you've already cited in full, when another authority has intervened since you last referred to it. Drop the case name to just the first party once the reader knows the case.
Id.     *Id.* at 651.
        Id. Use ONLY when the immediately preceding citation is to the SAME source. "Id." alone = same source and same page; "Id. at <page>" = same source, different page. If any other authority intervenes, switch to the short form instead.

Components: reporter 576 U.S. 644 (not used: 192 L. Ed. 2d 609, 135 S. Ct. 2584, 2015 U.S. LEXIS 4250) · court scotus (omitted) · decided 2015-06-26
Doc type: practitioner · Placement: unknown

Notes:
  - For U.S. Supreme Court cases, cite to the U.S. Reports ("U.S.") alone and omit the court from the parenthetical — the reporter already identifies the Court. Do not add the parallel S. Ct. or L. Ed. cites.
  - Placement matters for the case name. In a TEXTUAL SENTENCE (the case name is part of your prose, e.g. the subject of the sentence), spell the words out; only the always-abbreviated common words (Ass’n, Bros., Co., Corp., Inc., Ltd., No., &) are shortened. In a CITATION CLAUSE/SENTENCE (a standalone cite), abbreviate every word covered by the abbreviation table.
  - Document type changes presentation, not the underlying components. PRACTITIONER documents (briefs, motions, memos — Bluepages) put citations inline in ordinary roman type with the case name italicized or underlined. ACADEMIC documents (law-review articles — Whitepages) put citations in footnotes; in a full footnote cite the case name is not italicized, but it IS italicized in short forms and when used in textual sentences.

Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.
```

_Output recorded against CourtListener data fetched on 2026-11-26 (the same records as `test/fixtures/`). `test/cli.test.mjs` re-runs every command here and fails if the output changes._

**Claude replies:**

> From CourtListener (cluster 2812209), formatted for a brief:
>
> - **Full** (first cite): *Obergefell v. Hodges*, 576 U.S. 644, 651 (2015).
> - **Short** (later cite, another authority in between): *Obergefell*, 576 U.S. at 651.
> - **Id.** (immediately after a cite to Obergefell): *Id.* at 651.
>
> U.S. Reports was used, so the court is left out of the parenthetical and the parallel S. Ct. / L. Ed. cites are dropped. If the case name sits inside your sentence rather than in a standalone cite, tell me and I'll redo the name. Drafting aid only, not legal advice: check it against the reporter before filing.
