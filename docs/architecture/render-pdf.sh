#!/bin/bash
# Regenerates bm-feature-matrix.pdf from bm-feature-matrix.md.
#
# Markdown -> HTML goes through pandoc (reliable table/markup conversion);
# HTML -> PDF goes through headless Chrome's print-to-pdf (correct, natural
# page-breaking for a tall table -- unlike pandoc's own --pdf-engine=typst
# path, which wraps the table in a non-breakable typst figure and overflows
# once it's too tall for one page; seen 2026-12-02).
#
# Also avoid putting two or more arrows/similar symbols back-to-back with no
# surrounding spaces inside a long table cell -- with no legal word-wrap
# point, this can overflow that line across the whole table width in either
# rendering path (also seen 2026-12-02, row 11; fixed by spacing the arrows
# in that row's Ours cell).

set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ ! -x "$chrome" ]; then
    echo "error: Google Chrome not found at: $chrome" >&2
    exit 1
fi
if ! command -v pandoc >/dev/null 2>&1; then
    echo "error: pandoc not found (brew install pandoc)" >&2
    exit 1
fi

html_tmp="$(mktemp -t bm-feature-matrix-XXXXXX).html"
trap 'rm -f "$html_tmp"' EXIT

pandoc bm-feature-matrix.md -t html -o "$html_tmp" --standalone \
    --template=pdf-template.html \
    -M title="Feature Matrix — setup-memory-workflow vs. Native Basic Memory Claude Code Plugin"

"$chrome" --headless --disable-gpu --no-pdf-header-footer \
    --print-to-pdf="$script_dir/bm-feature-matrix.pdf" \
    "file://$html_tmp" 2>/dev/null

echo "Wrote $script_dir/bm-feature-matrix.pdf"
file "$script_dir/bm-feature-matrix.pdf"
