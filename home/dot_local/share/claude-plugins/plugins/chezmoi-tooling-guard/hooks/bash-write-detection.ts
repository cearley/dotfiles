import { hasUnclosedSubshellOrBacktick, hasUnquotedPipe, leadingVerb, segmentBoundaries } from './shell-scan';

// The trailing/leading char class also excludes backtick and both parens, not
// just whitespace/`;&|'"`: without that, a candidate sitting right before a
// substitution's closing `)`/backtick (e.g. `$(cat <managed>)`) swallows that
// punctuation into the "path", which then fails the managed-path lookup below
// and silently falls through to allow -- fail-open, the opposite of this
// guard's purpose. Found via the $(...)/backtick tests added alongside
// `hasUnclosedSubshellOrBacktick`.
const CANDIDATE_PATTERN = /(?:~|\/[^\s;&|'"`()]*?)\/?\.claude[\w-]*\/[^\s;&|'"`()]*/g;
// Non-global copy for a single .test() call -- a global regex's mutable lastIndex
// would corrupt reuse across calls, so this can't just be CANDIDATE_PATTERN itself.
// Derived from .source (not hand-retyped) so the two can never drift out of sync.
const CANDIDATE_PATTERN_TEST = new RegExp(CANDIDATE_PATTERN.source);

const READ_VERBS = new Set(['cat', 'grep', 'rg', 'ls', 'head', 'tail', 'diff', 'stat', 'wc', 'file']);
const EXEC_SCRIPT_VERBS = new Set(['bash', 'sh', 'zsh', 'source', '.']);
const SAFE_HEREDOC_CONSUMER_VERBS = new Set(['cat', 'tee', 'hc', 'hcom']);
const INLINE_INTERPRETER_VERBS = new Set(['bash', 'sh', 'zsh', 'python', 'python3', 'node', 'perl', 'ruby']);
const INLINE_CODE_ARG = /-[a-zA-Z]*[ce]\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g;
const WRITE_INDICATOR =
  /(>{1,2}|&>|\bopen\(|\b(?:cp|mv|rm|tee|sed|ln|truncate|dd|install|patch|chmod|touch|mkdir|rsync)\b|\.(?:write|write_text|write_bytes|writelines|touch|unlink|mkdir|rename|replace)\(|shutil\.(?:copy\w*|move|rmtree)|os\.(?:remove|rename|unlink|replace|makedirs|chmod)\b)/;
const REDIRECT_BEFORE = /(?:\d+)?&?>{1,2}\|?\s*$/;
const UNSAFE_FIND_FLAGS = /(^|\s)-(?:delete|exec|execdir|ok|okdir|fprint|fprintf|fls)\b/;

// True only for a provably-safe read or script-execution use of the candidate at
// `matchStart`. Everything else -- including an unrecognized verb -- returns
// false and keeps today's deny: fail closed, not fail open.
function isSafeReadOrExec(command: string, bounds: number[], matchStart: number): boolean {
  let segStart = 0;
  for (const b of bounds) {
    if (b <= matchStart) segStart = b;
    else break;
  }
  const before = command.slice(segStart, matchStart);
  if (REDIRECT_BEFORE.test(before)) return false;
  if (hasUnclosedSubshellOrBacktick(before)) return false;
  const verb = leadingVerb(before);
  if (!verb) return false;
  if (READ_VERBS.has(verb)) return true;
  if (verb === 'find') {
    let segEnd = command.length;
    for (const b of bounds) {
      if (b > matchStart) {
        segEnd = b;
        break;
      }
    }
    const whole = command.slice(segStart, segEnd);
    return !UNSAFE_FIND_FLAGS.test(whole);
  }
  if (EXEC_SCRIPT_VERBS.has(verb)) {
    if (/(^|\s)-[a-zA-Z]*[ce]\b/.test(before)) return false;
    return /^\s*(?:sudo\s+)?\S+\s+(?:-\S+\s+)*$/.test(before);
  }
  return false;
}

// Spans of every `-c`/`-e` quoted-code argument whose OWN leading verb is an
// interpreter -- never `sed -e`, `grep -e`, etc. Each span carries its own
// write-indicator verdict, judged on that string's content alone.
function inlineCodeSpans(command: string, bounds: number[]): { start: number; end: number; hasWriteIndicator: boolean }[] {
  const spans: { start: number; end: number; hasWriteIndicator: boolean }[] = [];
  for (const m of command.matchAll(INLINE_CODE_ARG)) {
    const flagStart = m.index ?? 0;
    let segStart = 0;
    for (const b of bounds) {
      if (b <= flagStart) segStart = b;
      else break;
    }
    const verb = leadingVerb(command.slice(segStart, flagStart));
    if (!verb || !INLINE_INTERPRETER_VERBS.has(verb)) continue;
    const code = m[1] ?? m[2] ?? '';
    const start = flagStart + m[0].indexOf(code);
    spans.push({ start, end: start + code.length, hasWriteIndicator: WRITE_INDICATOR.test(code) });
  }
  return spans;
}

// Only strip a heredoc body when its consumer is a non-executing data sink
// (cat / tee / hc / hcom) AND the WHOLE opening line -- both before and after
// the `<<` operator -- mentions no managed-looking path, AND the consumer's own
// stdout isn't piped onward to something that would actually run the body
// (`cat <<EOF | bash`). A redirect target named after `<<` (`cat <<EOF >
// <managed>`) blocks stripping exactly like one named before it already did.
function stripSafeHeredocBodies(command: string): string {
  const heredocRe = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2(?=\s|$)/g;
  return command.replace(heredocRe, (full, _q, _delim, body, matchOffset: number) => {
    const opIdx = matchOffset + full.indexOf('<<');
    const bounds = segmentBoundaries(command);
    let segStart = 0;
    for (const b of bounds) {
      if (b <= opIdx) segStart = b;
      else break;
    }
    const preHeredoc = command.slice(segStart, opIdx);
    const verb = leadingVerb(preHeredoc);
    if (!verb || !SAFE_HEREDOC_CONSUMER_VERBS.has(verb)) return full;
    const lineEnd = command.indexOf('\n', opIdx);
    const openingLine = command.slice(segStart, lineEnd === -1 ? command.length : lineEnd);
    if (CANDIDATE_PATTERN_TEST.test(openingLine)) return full;
    const afterOperator = command.slice(opIdx, lineEnd === -1 ? command.length : lineEnd);
    if (hasUnquotedPipe(afterOperator)) return full; // consumer's stdout piped onward -- can't vouch for the downstream command
    return full.replace(body, '<<heredoc-data-stripped>>');
  });
}

// The whole "does this Bash command write somewhere it shouldn't" decision in
// one call: strips safe heredoc bodies, finds every `.claude*`-looking path
// candidate, and keeps only the ones not provably safe to leave alone (an
// inline interpreter span with a write indicator, or a bare use that isn't a
// recognized read/exec verb). Candidates starting with `~` are expanded
// against `home`. Callers never need the heredoc/segment/inline-span/verb
// machinery this hides -- only the final candidate paths.
export function findUnsafeCandidatePaths(command: string, home: string): string[] {
  const scanned = stripSafeHeredocBodies(command);
  const bounds = segmentBoundaries(scanned);
  const inlineSpans = inlineCodeSpans(scanned, bounds);
  const candidates: string[] = [];
  for (const m of scanned.matchAll(CANDIDATE_PATTERN)) {
    const idx = m.index ?? 0;
    const span = inlineSpans.find((s) => idx >= s.start && idx < s.end);
    const safe = span ? !span.hasWriteIndicator : isSafeReadOrExec(scanned, bounds, idx);
    if (safe) continue;
    candidates.push(m[0].startsWith('~') ? home + m[0].slice(1) : m[0]);
  }
  return candidates;
}
