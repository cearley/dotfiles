import type { EngineInterface } from 'claude-code';

// Filesystem/environment primitives for this guard: resolving $HOME, chezmoi's
// source root, and a generic regex-escaping helper. No chezmoi-managed-file
// or write-detection knowledge lives here -- see managed-path.ts and
// bash-write-detection.ts for that.

export async function homeDir($: EngineInterface): Promise<string> {
  const result = await $.process.run(['printenv', 'HOME']);
  return result.stdout.trim();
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
