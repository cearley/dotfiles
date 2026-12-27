import type { EngineInterface } from 'claude-code';

// Filesystem/environment primitives for this guard: resolving $HOME, chezmoi's
// source root, and a generic regex-escaping helper. No chezmoi-managed-file
// or write-detection knowledge lives here -- see managed-path.ts and
// bash-write-detection.ts for that.

// Throws rather than returning an empty/relative string on failure: every
// inScope check below is a regex anchored on this value, so a bad HOME would
// otherwise make every path fall out of scope and silently allow -- the
// opposite of this guard's purpose. Callers already fail safe to "ask" on a
// thrown error (see register.ts's EVAL_FAILURE).
export async function homeDir($: EngineInterface): Promise<string> {
  const result = await $.process.run(['printenv', 'HOME']);
  const home = result.stdout.trim();
  if (result.exitCode !== 0 || !home.startsWith('/')) throw new Error('HOME is unresolved or not an absolute path');
  return home;
}

// chezmoi source-path with no argument prints the source directory root
// ($HOME/.local/share/chezmoi/home, typically). Undefined when chezmoi isn't
// reachable at all -- callers fail safe to "ask" in that case, never "deny".
export async function chezmoiSourceRoot($: EngineInterface): Promise<string | undefined> {
  const result = await $.process.run(['chezmoi', 'source-path']).catch(() => undefined);
  return result?.exitCode === 0 ? result.stdout.trim() : undefined;
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
