# docs/architecture/

Living architecture docs for this repo's own tooling (not chezmoi-managed source — these describe the repo, they aren't deployed anywhere).

## bm-feature-matrix.md has a generated PDF companion

After editing `bm-feature-matrix.md`, regenerate `bm-feature-matrix.pdf` before committing:

```sh
./render-pdf.sh
```

Do not reach for `pandoc --pdf-engine=typst` directly — it wraps the table in a non-breakable typst figure that overflows once the table is too tall for one page, and has its own justify/line-breaking glitches on top of that (both found 2026-12-02). `render-pdf.sh` instead goes markdown → HTML (pandoc, via `pdf-template.html` for the A4-landscape/dark-header styling) → PDF (headless Chrome's print-to-pdf), which breaks cleanly at row boundaries. See the doc's own "Regenerating the PDF" section for the full story.

Also avoid two or more `→`/similar symbols back-to-back with no surrounding spaces inside a long table cell — with no legal word-wrap point, a renderer can overflow that line across the whole table width.

## archive/

Superseded versions of a doc, kept verbatim with an added banner pointing at the current version. Don't edit files here; write a new archived copy instead.
