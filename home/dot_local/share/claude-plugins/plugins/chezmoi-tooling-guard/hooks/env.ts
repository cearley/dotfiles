import type { EngineInterface } from 'claude-code';

// Filesystem/environment primitives for this guard: resolving $HOME, chezmoi's
// source root, and whether a real path is even in scope. No chezmoi-managed-
// file or write-detection knowledge lives here -- see managed-path.ts and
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

export function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx <= 0 ? '/' : p.slice(0, idx);
}

// In scope for this guard at all: under $HOME/.claude*/ (live/deployed) or
// the chezmoi source tree's dot_claude*/ directory (unapplied edits). Anything
// else returns false immediately -- no further resolution work needed.
export function inScope(realPath: string, home: string, sourceRoot: string | undefined): boolean {
  if (new RegExp(`^${escapeRe(home)}/\\.claude[^/]*/`).test(realPath)) return true;
  if (sourceRoot && new RegExp(`^${escapeRe(sourceRoot)}/dot_claude[^/]*/`).test(realPath)) return true;
  return false;
}

export async function realPathOf($: EngineInterface, path: string): Promise<string> {
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => undefined);
  return stat?.realPath ?? path;
}
