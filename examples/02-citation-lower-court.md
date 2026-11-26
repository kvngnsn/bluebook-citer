# Example 2: reporter citation, lower court, law-review footnote

**User:** "Footnote for my law review note: 253 F.3d 34, at 50-51. The case name is part of the sentence."

**Claude parses:** citation "253 F.3d 34"; pin 50-51; document type academic; placement textual.

**Claude runs:**

```sh
node bin/cite.mjs --citation "253 F.3d 34" --pin 50-51 --doc academic --placement textual --markdown
```

**Output:**

```text
United States v. Microsoft Corp.
CourtListener cluster 185418 · https://www.courtlistener.com/opinion/185418/united-states-v-microsoft-corp/

Full    *United States v. Microsoft Corp.*, 253 F.3d 34, 50-51 (D.C. Cir. 2001).
        Full citation. Use the FIRST time you cite a source in a document (or the first time in a new major section, per local rule).
Short   *United States*, 253 F.3d at 50-51.
        Short form. Use for a LATER citation to a source you've already cited in full, when another authority has intervened since you last referred to it. Drop the case name to just the first party once the reader knows the case.
Id.     *Id.* at 50-51.
        Id. Use ONLY when the immediately preceding citation is to the SAME source. "Id." alone = same source and same page; "Id. at <page>" = same source, different page. If any other authority intervenes, switch to the short form instead.

Components: reporter 253 F.3d 34 (not used: 346 U.S. App. D.C. 330, 2001 U.S. App. LEXIS 14324, 2001 WL 721343) · court cadc -> "D.C. Cir." · decided 2001-06-28
Doc type: academic · Placement: textual

Notes:
  - The short-form name "United States" is a common litigant or procedural phrase. Bluebook short forms normally use a distinctive party name instead — edit the short form by hand (verify).
  - Document type changes presentation, not the underlying components. PRACTITIONER documents (briefs, motions, memos — Bluepages) put citations inline in ordinary roman type with the case name italicized or underlined. ACADEMIC documents (law-review articles — Whitepages) put citations in footnotes; in a full footnote cite the case name is not italicized, but it IS italicized in short forms and when used in textual sentences.

Drafting aid only, not legal advice. Verify every citation against the official source and the current Bluebook before filing.
```

_Output recorded against CourtListener data fetched on 2026-11-26 (the same records as `test/fixtures/`). `test/cli.test.mjs` re-runs every command here and fails if the output changes._

The citation-lookup record carries no court, so the CLI made one more request (the docket) to get `cadc`, which the court table maps to "D.C. Cir.".

**Claude replies:**

> - **Full:** *United States v. Microsoft Corp.*, 253 F.3d 34, 50-51 (D.C. Cir. 2001). (Italic because the name is part of a textual sentence; in a standalone footnote citation clause it would be roman.)
> - **Short:** the tool produced "*United States*, 253 F.3d at 50-51." and flagged it: "United States" is a common litigant. Use the other party from the CourtListener caption instead: *Microsoft*, 253 F.3d at 50-51. Please confirm.
> - **Id.:** *Id.* at 50-51.
>
> Drafting aid only, not legal advice. Verify before publication.
