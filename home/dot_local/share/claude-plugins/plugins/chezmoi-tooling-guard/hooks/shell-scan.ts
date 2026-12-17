// Generic, domain-agnostic shell-command text scanning: segment boundaries,
// pipe/subshell detection, leading-verb extraction. No chezmoi or write-
// detection knowledge here -- just shell-syntax heuristics, reused by both
// managed-path.ts's key-touch check and bash-write-detection.ts's policy.

export function leadingVerb(segment: string): string | undefined {
  const m = segment.match(/^\s*(?:sudo\s+)?(\S+)/);
  return m?.[1]?.split('/').pop();
}

// Boundary offsets (not shell-exact -- a heuristic, not a parser): every point
// right after an unquoted `;`, newline, `&&`, `||`, lone `|`, or lone `&`
// (the background operator). Known limits: no `$(...)`/backtick *parsing*
// (presence detection only, see `hasUnclosedSubshellOrBacktick`), no
// POSIX-correct quote-escape tracking.
export function segmentBoundaries(command: string): number[] {
  const bounds = [0];
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (inSingle) {
      if (c === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (c === '"' && command[i - 1] !== '\\') inDouble = false;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      continue;
    }
    if (c === '"') {
      inDouble = true;
      continue;
    }
    if (c === ';' || c === '\n') {
      bounds.push(i + 1);
      continue;
    }
    if (c === '&' && command[i + 1] === '&') {
      bounds.push(i + 2);
      i++;
      continue;
    }
    if (c === '&') {
      // A lone `&` backgrounds the command before it -- a real boundary --
      // unless it sits next to a `>` or `<` as part of a redirect (`2>&1`,
      // `>&2`, `&>file`, `<&3`, `<&-`): then it's not an operator at all.
      const prev = command[i - 1];
      const next = command[i + 1];
      if (prev !== '>' && prev !== '<' && next !== '>' && next !== '<') bounds.push(i + 1);
      continue;
    }
    if (c === '|' && command[i + 1] === '|') {
      bounds.push(i + 2);
      i++;
      continue;
    }
    if (c === '|') {
      bounds.push(i + 1);
      continue;
    }
  }
  return bounds;
}

// True for a genuine unquoted `|` (not `||`, not inside a quoted string) --
// a lighter sibling of segmentBoundaries' quote tracking, scoped to one
// substring rather than the whole command.
export function hasUnquotedPipe(text: string): boolean {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inSingle) {
      if (c === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (c === '"' && text[i - 1] !== '\\') inDouble = false;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      continue;
    }
    if (c === '"') {
      inDouble = true;
      continue;
    }
    if (c === '|' && text[i + 1] === '|') {
      i++;
      continue;
    } // `||` isn't a pipe
    if (c === '|') return true;
  }
  return false;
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
