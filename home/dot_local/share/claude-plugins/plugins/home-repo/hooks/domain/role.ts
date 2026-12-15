// Which role this session plays, decided once at session.start:
//   home  - the session's root holds .claude/home.json
//   child - started by a home session (HOME_PARENT names it)
//   off   - neither, or HOME_REPO_DISABLE=1
// Pure: register.ts reads the env and the file and passes them in.

export type RoleEnv = {
  HOME_REPO_DISABLE?: string;
  HOME_PARENT?: string;
  HOME_SELF?: string;
  HC_TERMINAL_ID?: string;
};

export type Role = { kind: 'off'; why: string } | { kind: 'home'; root: string } | { kind: 'child'; parent: string; self: string };

export const MANIFEST = '.claude/home.json';

export function decideRole(env: RoleEnv, root: string, hasManifest: boolean): Role {
  if (env.HOME_REPO_DISABLE === '1') return { kind: 'off', why: 'HOME_REPO_DISABLE=1' };
  const parent = env.HOME_PARENT;
  // A session started from inside the parent's own terminal (a nested
  // `claude -p` from Bash) inherits HOME_PARENT but is not a child.
  if (parent && env.HOME_SELF && env.HC_TERMINAL_ID && env.HC_TERMINAL_ID !== parent) {
    return { kind: 'child', parent, self: env.HOME_SELF };
  }
  if (hasManifest) return { kind: 'home', root };
  return { kind: 'off', why: parent ? 'HOME_PARENT is set but this is not a sub-agent terminal' : 'no .claude/home.json' };
}
