// PATH cleanup for repo sessions and shell quoting for --dry-run lines. Pure.

// This session's PATH without entries that die with it (per-shell temp dirs
// such as frum's, Claude plugin caches) or that never resolve (a literal ~),
// de-duplicated in order.
export function sessionPath(path: string, tmpdir: string | undefined): string {
  const tmp = (tmpdir || '/tmp').replace(/\/+$/, '');
  const out: string[] = [];
  for (const p of path.split(':')) {
    if (p === '' || p.startsWith('~') || p.startsWith(`${tmp}/`) || p.startsWith('/var/folders/') || p.includes('/plugins/cache/')) continue;
    if (!out.includes(p)) out.push(p);
  }
  return out.join(':');
}

const SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

// One word, quoted for a POSIX shell only when it needs it.
export function shellQuote(word: string): string {
  return SAFE.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

export const shellLine = (argv: readonly string[]): string => argv.map(shellQuote).join(' ');
