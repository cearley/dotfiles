import type { EngineInterface, Register } from 'claude-code';

async function homeDir($: EngineInterface): Promise<string> {
  const result = await $.process.run(['printenv', 'HOME']);
  return result.stdout.trim();
}

// chezmoi source-path with no argument prints the source directory root
// ($HOME/.local/share/chezmoi/home, typically). Undefined when chezmoi isn't
// reachable at all -- callers fail safe to "ask" in that case, never "deny".
async function chezmoiSourceRoot($: EngineInterface): Promise<string | undefined> {
  const result = await $.process.run(['chezmoi', 'source-path']).catch(() => undefined);
  return result?.exitCode === 0 ? result.stdout.trim() : undefined;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx <= 0 ? '/' : p.slice(0, idx);
}

// In scope for this guard at all: under $HOME/.claude*/ (live/deployed) or
// the chezmoi source tree's dot_claude*/ directory (unapplied edits).
// Everything else returns false immediately, same as the bash hook this
// replaces -- no further resolution work for an out-of-scope path.
function inScope(realPath: string, home: string, sourceRoot: string | undefined): boolean {
  if (new RegExp(`^${escapeRe(home)}/\\.claude[^/]*/`).test(realPath)) return true;
  if (sourceRoot && new RegExp(`^${escapeRe(sourceRoot)}/dot_claude[^/]*/`).test(realPath)) return true;
  return false;
}

async function realPathOf($: EngineInterface, path: string): Promise<string> {
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => undefined);
  return stat?.realPath ?? path;
}

const MANAGED_KEYS = ['skillOverrides', 'hooks', 'enabledPlugins', 'extraKnownMarketplaces', 'permissions', '_chezmoiManaged'];

function stripWs(s: string): string {
  return s.replace(/\s+/g, '');
}

// Whether old_string/new_string touches a chezmoi-managed baseline key -- by
// naming it directly, or via a nested value without the key name itself
// (e.g. one permissions.allow entry) -- compared whitespace-stripped, since
// old_string rarely matches JSON.stringify's own formatting.
async function managedKeyTouched($: EngineInterface, oldString: string, newString: string, path: string): Promise<boolean> {
  const haystack = `${oldString}\n${newString}`;
  if (MANAGED_KEYS.some((key) => haystack.includes(`"${key}"`))) return true;
  if (!oldString) return false;

  const text = await $.fs.read(path).catch(() => undefined);
  if (text === undefined) return false;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  const picked: Record<string, unknown> = {};
  for (const key of MANAGED_KEYS) if (key in parsed) picked[key] = parsed[key];
  const managedNorm = stripWs(JSON.stringify(picked));
  const oldNorm = stripWs(oldString);
  return oldNorm.length > 0 && managedNorm.includes(oldNorm);
}

type Verdict = { decision: 'deny' | 'ask'; reason: string };

async function checkManagedPath(
  $: EngineInterface,
  filePath: string,
  tool: 'Edit' | 'Write',
  env: { home: string; sourceRoot: string | undefined },
  editInput?: { old_string?: string; new_string?: string },
): Promise<Verdict | undefined> {
  const realPath = await realPathOf($, filePath);
  if (!inScope(realPath, env.home, env.sourceRoot)) return undefined;

  const managedResult = await $.process.run(['chezmoi', 'managed', '--path-style', 'absolute', realPath]).catch(() => undefined);
  if (!managedResult) {
    return { decision: 'ask', reason: "chezmoi isn't reachable, so managed-file detection is disabled for this call -- treat this edit with extra care." };
  }
  if (managedResult.exitCode !== 0 || !managedResult.stdout.trim()) return undefined; // not chezmoi-managed

  const sourceResult = await $.process.run(['chezmoi', 'source-path', realPath]).catch(() => undefined);
  const sourcePath = sourceResult?.exitCode === 0 ? sourceResult.stdout.trim() : `(run: chezmoi source-path "${realPath}")`;

  if (!realPath.endsWith('settings.json')) {
    return {
      decision: 'deny',
      reason: `This file is chezmoi-managed (tracked from ${sourcePath}). Editing the deployed copy directly gets silently overwritten or reasserted on the next chezmoi apply -- edit the source instead.`,
    };
  }

  const editHint = `Edit ${dirname(sourcePath)}/.claude-settings.json (read by ${sourcePath}) instead, then chezmoi apply`;

  if (tool === 'Write') {
    return {
      decision: 'deny',
      reason: `This settings.json is chezmoi-managed. A full overwrite bypasses the modify_ merge model regardless of which keys change -- ${editHint}.`,
    };
  }

  const touched = await managedKeyTouched($, editInput?.old_string ?? '', editInput?.new_string ?? '', realPath);
  if (!touched) return undefined;
  return {
    decision: 'deny',
    reason: `skillOverrides/hooks/enabledPlugins/extraKnownMarketplaces/permissions/_chezmoiManaged in settings.json are chezmoi-managed baseline keys, not local toggles. ${editHint} -- a direct edit here drifts from source and gets silently overwritten or reasserted on the next apply.`,
  };
}

// The trailing/leading char class also excludes backtick and both parens, not
// just whitespace/`;&|'"`: without that, a candidate sitting right before a
// substitution's closing `)`/backtick (e.g. `$(cat <managed>)`) swallows that
// punctuation into the "path", which then fails the managed-path lookup below
// and silently falls through to allow -- fail-open, the opposite of this
// guard's purpose. Found via the $(...)/backtick tests added alongside
// `hasUnclosedSubshellOrBacktick`.
const CANDIDATE_PATTERN = /(?:~|\/[^\s;&|'"`()]*?)\/?\.claude[\w-]*\/[^\s;&|'"`()]*/g;
const CANDIDATE_PATTERN_TEST = /(?:~|\/[^\s;&|'"`()]*?)\/?\.claude[\w-]*\/[^\s;&|'"`()]*/;

const READ_VERBS = new Set(['cat', 'grep', 'rg', 'ls', 'head', 'tail', 'diff', 'stat', 'wc', 'file']);
const EXEC_SCRIPT_VERBS = new Set(['bash', 'sh', 'zsh', 'source', '.']);
const SAFE_HEREDOC_CONSUMER_VERBS = new Set(['cat', 'tee', 'hc', 'hcom']);
const INLINE_INTERPRETER_VERBS = new Set(['bash', 'sh', 'zsh', 'python', 'python3', 'node', 'perl', 'ruby']);
const INLINE_CODE_ARG = /-[a-zA-Z]*[ce]\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g;
const WRITE_INDICATOR =
  /(>{1,2}|&>|\bopen\(|\b(?:cp|mv|rm|tee|sed|ln|truncate|dd|install|patch|chmod|touch|mkdir|rsync)\b|\.(?:write|write_text|write_bytes|writelines|touch|unlink|mkdir|rename|replace)\(|shutil\.(?:copy\w*|move|rmtree)|os\.(?:remove|rename|unlink|replace|makedirs|chmod)\b)/;
const REDIRECT_BEFORE = /(?:\d+)?&?>{1,2}\|?\s*$/;
const UNSAFE_FIND_FLAGS = /(^|\s)-(?:delete|exec|execdir|ok|okdir|fprint|fprintf|fls)\b/;

function leadingVerb(segment: string): string | undefined {
  const m = segment.match(/^\s*(?:sudo\s+)?(\S+)/);
  return m?.[1]?.split('/').pop();
}

// Boundary offsets (not shell-exact -- a heuristic, not a parser): every point
// right after an unquoted `;`, newline, `&&`, `||`, or lone `|`. Documented
// limits: no `$(...)`/backtick *parsing* (only presence detection, see
// `hasUnclosedSubshellOrBacktick`), no POSIX-correct escape tracking inside
// double quotes beyond a simple `\"` check.
function segmentBoundaries(command: string): number[] {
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
// reused, lighter-weight sibling of segmentBoundaries' quote tracking, scoped
// to one short substring rather than the whole command.
function hasUnquotedPipe(text: string): boolean {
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
function hasUnclosedSubshellOrBacktick(before: string): boolean {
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

const ADD_PATTERN = /(^|[\s;&|])chezmoi\s+(\S+\s+)?(add|re-add)\s+[^;&|]*\.claude[\w-]*\/settings\.json/;

export const register: Register = (on) => {
  on('tool.check', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const input = e.input as { file_path?: string; old_string?: string; new_string?: string };
    if (!input.file_path) return next(e);
    const home = await homeDir($);
    const sourceRoot = await chezmoiSourceRoot($);
    const verdict = await checkManagedPath($, input.file_path, e.tool as 'Edit' | 'Write', { home, sourceRoot }, input);
    return verdict ?? next(e);
  }).catch(() => ({ decision: 'ask' as const, reason: 'chezmoi-tooling-guard failed to evaluate this call -- review manually.' }));

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const input = e.input as { command?: string };
    const command = input.command ?? '';
    if (!command) return next(e);

    if (ADD_PATTERN.test(command)) {
      return {
        decision: 'deny' as const,
        reason:
          "A profile settings.json is a chezmoi modify_ target: `chezmoi add` would replace its merge script with a full snapshot of the live file (runtime keys included), and `re-add` does nothing. Edit the .claude-settings.json next to that profile's modify_settings.json.tmpl instead, then chezmoi apply.",
      };
    }

    const home = await homeDir($);
    const expanded = command.replaceAll('$HOME', home).replaceAll('${HOME}', home);
    const scanned = stripSafeHeredocBodies(expanded);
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
    if (candidates.length === 0) return next(e);

    const sourceRoot = await chezmoiSourceRoot($);
    let askVerdict: Verdict | undefined;
    for (const candidate of candidates) {
      const verdict = await checkManagedPath($, candidate, 'Write', { home, sourceRoot });
      if (!verdict) continue;
      if (verdict.decision === 'deny') return verdict;
      askVerdict ??= verdict;
    }
    return askVerdict ?? next(e);
  }).catch(() => ({ decision: 'ask' as const, reason: 'chezmoi-tooling-guard failed to evaluate this call -- review manually.' }));
};
