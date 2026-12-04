import type { Register } from 'claude-code';
import { CANDIDATE_PATTERN, inlineCodeSpans, isSafeReadOrExec, stripSafeHeredocBodies } from './bash-write-detection';
import { chezmoiSourceRoot, homeDir } from './env';
import { checkManagedPath, type Verdict } from './managed-path';
import { segmentBoundaries } from './shell-scan';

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
