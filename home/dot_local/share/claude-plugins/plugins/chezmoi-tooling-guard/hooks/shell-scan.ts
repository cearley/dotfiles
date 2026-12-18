// Generic, domain-agnostic shell-command text scanning: segment boundaries,
// pipe/subshell detection, leading-verb extraction. No chezmoi or write-
// detection knowledge here -- just shell-syntax heuristics, reused by both
// managed-path.ts's key-touch check and bash-write-detection.ts's policy.

export function leadingVerb(segment: string): string | undefined {
  const m = segment.match(/^\s*(?:sudo\s+)?(\S+)/);
  return m?.[1]?.split('/').pop();
}

// Quoted spans, same length, so the regexes below never mistake a separator
// inside a string for a real operator. An unquoted opening `'`/`"` with no
// matching close swallows to end-of-string, same as a real shell would stall
// waiting for the rest of the string -- never treated as if the quote never
// opened. A `"` is closed only after an unescaped position (`\\.` consumes an
// escaped char, including an escaped backslash, as one unit, so `\\"` closes
// on the real quote rather than treating it as escaped).
const QUOTED_SPAN = /'[^']*(?:'|$)|"(?:[^"\\]|\\.)*(?:"|$)/g;

function maskQuotes(command: string): string {
  return command.replace(QUOTED_SPAN, (q) => 'Q'.repeat(q.length));
}

// Boundary offsets (not shell-exact -- a heuristic, not a parser): every point
// right after an unquoted `;`, newline, `&&`, `||`, lone `|`, or lone `&`
// (the background operator, excluded when adjacent to `<`/`>` as part of a
// redirect like `2>&1`, `>&2`, `&>file`, `<&3`, `<&-`). Known limits: no
// `$(...)`/backtick *parsing* (presence detection only, see
// `hasUnclosedSubshellOrBacktick`), no POSIX-correct quote-escape tracking.
const BOUNDARY_OPERATOR = /;|\n|&&|\|\|?|(?<![<>])&(?![<>])/g;

export function segmentBoundaries(command: string): number[] {
  const bounds = [0];
  for (const m of maskQuotes(command).matchAll(BOUNDARY_OPERATOR)) bounds.push((m.index ?? 0) + m[0].length);
  return bounds;
}

// True for a genuine unquoted `|` (not `||`, not inside a quoted string) --
// a lighter sibling of segmentBoundaries, scoped to one substring rather than
// the whole command.
export function hasUnquotedPipe(text: string): boolean {
  return [...maskQuotes(text).matchAll(/\|\|?/g)].some((m) => m[0].length === 1);
}

// The two below take an already-computed `bounds` array rather than a command
// string, so a caller scanning many positions in the same command (e.g. once
// per path candidate) pays for segmentBoundaries' quote-masking once, not per
// lookup. profile-scope.ts has its own same-named, command-string-based pair
// for its narrower, single-call-per-command use -- not shared here, since
// recomputing bounds there costs nothing extra and that file deliberately
// doesn't depend on this one's security-tuned boundary set.

export function segmentStartBefore(bounds: number[], index: number): number {
  let start = 0;
  for (const b of bounds) {
    if (b <= index) start = b;
    else break;
  }
  return start;
}

export function segmentEndAfter(bounds: number[], index: number, length: number): number {
  for (const b of bounds) if (b > index) return b;
  return length;
}

// A candidate inside an unterminated $(...) or an open backtick span is judged
// by neither the outer nor the inner command -- deny unconditionally. Without
// this, a safe outer read verb (e.g. `cat $(touch <managed>)`) would credit an
// inner write with its own read verdict.
export function hasUnclosedSubshellOrBacktick(before: string): boolean {
  let depth = 0;
  let backticks = 0;
  for (let i = 0; i < before.length; i++) {
    const c = before[i];
    if (c === '$' && before[i + 1] === '(') {
      depth++;
      i++;
      continue;
    }
    if (c === ')') depth = Math.max(0, depth - 1);
    if (c === '`' && before[i - 1] !== '\\') backticks++;
  }
  return depth > 0 || backticks % 2 === 1;
}
