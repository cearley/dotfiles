import type { EngineInterface, Register } from 'claude-code';
import { findUnsafeCandidatePaths } from './bash-write-detection';
import { chezmoiSourceRoot, homeDir } from './env';
import { checkManagedPath, type Verdict } from './managed-path';
import { checkProfileScope, looksLikePluginCommand } from './profile-scope';

// Entry point: wires the chezmoi-managed-path verdict (managed-path.ts), the
// Bash write-detection policy (bash-write-detection.ts) and the Bash
// profile-scope nudge (profile-scope.ts) into Edit/Write/Bash tool.check
// hooks. All chezmoi-domain decisions live in those modules -- this file
// only dispatches to them.

// `chezmoi add`/`re-add` on a profile settings.json corrupts its modify_
// merge script -- caught before the general Bash write-detection pass below.
const ADD_PATTERN = /(^|[\s;&|])chezmoi\s+(\S+\s+)?(add|re-add)\s+[^;&|]*\.claude[\w-]*\/settings\.json/;

const EVAL_FAILURE: Verdict = { decision: 'ask', reason: 'chezmoi-tooling-guard failed to evaluate this call -- review manually.' };

// Any denied candidate wins outright; otherwise surface the first "ask".
async function candidateVerdict($: EngineInterface, candidates: readonly string[], home: string, sourceRoot: string | undefined): Promise<Verdict | undefined> {
  let askVerdict: Verdict | undefined;
  for (const candidate of candidates) {
    const verdict = await checkManagedPath($, candidate, 'Write', { home, sourceRoot });
    if (!verdict) continue;
    if (verdict.decision === 'deny') return verdict;
    askVerdict ??= verdict;
  }
  return askVerdict;
}

// Candidate-path verdicts (deny or ask) win outright over the profile-scope
// check, so checkProfileScope is only even called when there isn't one
// already -- also sidesteps the unconditional chezmoiSourceRoot() spawn that
// candidates.length === 0 already ruled out needing.
async function bashVerdict($: EngineInterface, expanded: string, home: string): Promise<Verdict | undefined> {
  const candidates = findUnsafeCandidatePaths(expanded, home);
  const pluginCommand = looksLikePluginCommand(expanded);
  const sourceRoot = candidates.length > 0 || pluginCommand ? await chezmoiSourceRoot($) : undefined;

  const candidateResult = await candidateVerdict($, candidates, home, sourceRoot);
  if (candidateResult) return candidateResult;

  return pluginCommand ? await checkProfileScope($, expanded, sourceRoot) : undefined;
}

export const register: Register = (on) => {
  // Edit/Write: resolve the target path and ask managed-path.ts for a verdict.
  on('tool.check', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const input = e.input as { file_path?: string; old_string?: string; new_string?: string };
    if (!input.file_path) return next(e);
    const home = await homeDir($);
    const sourceRoot = await chezmoiSourceRoot($);
    const verdict = await checkManagedPath($, input.file_path, e.tool as 'Edit' | 'Write', { home, sourceRoot }, input);
    return verdict ?? next(e);
  }).catch(() => EVAL_FAILURE);

  // Bash: deny profile-settings.json add/re-add outright, then scan the
  // command for unsafe-looking managed-path candidates and verdict each one.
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
    // biome-ignore lint/suspicious/noTemplateCurlyInString: literal shell syntax to match against, not a forgotten interpolation
    const expanded = command.replaceAll('$HOME', home).replaceAll('${HOME}', home);
    const verdict = await bashVerdict($, expanded, home);
    return verdict ?? next(e);
  }).catch(() => EVAL_FAILURE);
};
