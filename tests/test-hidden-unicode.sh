#!/usr/bin/env bash
# Behaviour tests for checks/lint-hidden-unicode, in a scratch repo.
#
# Usage: tests/test-hidden-unicode.sh

set -euo pipefail

LINT="$(cd "$(dirname "$0")/.." && pwd)/checks/lint-hidden-unicode"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q "$scratch"
cd "$scratch"

pass=0
fail=0
check() { # <name> <expected exit code> <expected text in the output>
    local out rc=0
    out=$("$LINT" 2>&1) || rc=$?
    if [[ "$rc" -eq "$2" ]] && grep -qF -- "$3" <<<"$out"; then
        pass=$((pass + 1))
        echo "PASS  $1"
    else
        fail=$((fail + 1))
        echo "FAIL  $1 (exit $rc): $out"
    fi
}
stage() { # <file> <printf format>
    # shellcheck disable=SC2059 # the format holds the escapes under test
    printf "$2" >"$1"
    git add "$1"
}

# UTF-8 bytes in octal, because macOS bash 3.2 has no \u.
while read -r code bytes; do
    stage CLAUDE.md "one\ntwo ${bytes}three\n"
    check "U+$code is blocked" 1 "'CLAUDE.md':2: U+$code"
done <<'CASES'
001B \033
00AD \302\255
200B \342\200\213
200D \342\200\215
202E \342\200\256
2028 \342\200\250
2066 \342\201\246
3164 \343\205\244
FE01 \357\270\201
FE0F \357\270\217
FEFF \357\273\277
E0041 \363\240\201\201
E0101 \363\240\204\201
CASES

stage CLAUDE.md "bad byte \377 then \342\200\213\n"
check "an invalid byte doesn't hide the rest" 1 "U+200B"
stage CLAUDE.md "\342\232\240\357\270\217\357\270\217\n"
check "a second emoji mark is blocked" 1 "U+FE0F"
stage CLAUDE.md "\357\273\277caf\303\251 \342\232\240\357\270\217 \342\200\224 tab\there \\\\u200b\r\n"
check "ordinary text, emoji and escapes work" 0 ""
printf 'unstaged \342\200\213\n' >CLAUDE.md
check "unstaged changes are ignored" 0 ""
stage CLAUDE.md "fine\n"
stage image.png "\000\033"
stage empty ""
check "binary and empty files work" 0 ""
stage "$(printf 'a\342\200\213b.md')" "fine\n"
check "a file name is checked" 1 "a\\u200bb.md':0: U+200B"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
