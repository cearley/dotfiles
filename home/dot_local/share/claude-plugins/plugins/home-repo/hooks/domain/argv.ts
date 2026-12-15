// Repo-session argv and the sub-agent prompt. Pure.
//
// `hc run` and Herdr start a child with the hc server's environment, not this
// session's, so every argv is `env <vars> <agent> ...`: the effective
// CLAUDE_CONFIG_DIR (or `-u` so a stale server value can't leak in) and the
// cleaned PATH, plus HOME_* for a sub-agent.
//
// No --disallowedTools: "only hc send" is a session.send guard in the child
// (guards.ts), so SendMessage to the child's own subagents keeps working.
//
// Child rules (decided 2026-12-14, was a follow-up): the mod's own
// `prompt.compose` section in the child (prompt.ts, home-repo:child) is the
// source of truth now, since it can react to a manifest or childMessaging
// change later in the session. `--append-system-prompt` is only the
// fallback for a child whose profile lacks the mod at open time
// (plugins.ts, checked per repo); where that holds, `prompt` is given.
// Otherwise (the common case now), `childArgv`'s `prompt` is left out and
// no flag is added. The cost, unchanged from before: a child whose role
// check fails at runtime despite its profile having the mod (e.g.
// HOME_SELF doesn't match) composes no section and has no argv fallback
// either, so it has no rules that session.

import { childIntro, onlyHcClause } from './prompt';

export type SessionEnv = {
  path: string; // already cleaned (sessionPath)
  configDir?: string; // effective CLAUDE_CONFIG_DIR, or undefined for -u
};

export type SubEnv = {
  parent: string; // this terminal (HC_TERMINAL_ID)
  self: string; // the child's hc name
  manifest: string; // .claude/home.json
};

function envArgs(env: SessionEnv): string[] {
  const cfg = env.configDir ? [`PATH=${env.path}`, `CLAUDE_CONFIG_DIR=${env.configDir}`] : ['-u', 'CLAUDE_CONFIG_DIR', `PATH=${env.path}`];
  return ['env', ...cfg];
}

// A Herdr space or tab: a plain repo session, not a sub-agent.
export function spaceArgv(env: SessionEnv, agentBin: string): string[] {
  return [...envArgs(env), agentBin];
}

export function childArgv(env: SessionEnv, sub: SubEnv, agentBin: string, prompt?: string): string[] {
  const base = [...envArgs(env), `HOME_PARENT=${sub.parent}`, `HOME_SELF=${sub.self}`, `HOME_MANIFEST=${sub.manifest}`, agentBin];
  return prompt === undefined ? base : [...base, '--append-system-prompt', prompt];
}

export type PromptCtx = {
  home: string; // manifest name
  manifestPath: string;
  taskDir: string;
  agentPrefix: string;
  terminal: string;
  task?: string;
  siblings: string[];
  // childMessaging "any": no "only hc send" sentence.
  anyMessaging?: boolean;
};

export function childPrompt(c: PromptCtx): string {
  const t = c.terminal;
  const taskRule = c.task
    ? ` Cross-repo work in this session is tracked in one shared file, ${c.task} (read-only for you): read it by this absolute path for the item(s) assigned to you, and report status changes back to the home agent instead of editing the file yourself, e.g. \`hc send ${t} 'item N: done|blocked: <one line>'\`.`
    : ` If a request from the home agent spans more than one repo, expect it to name a shared task file under ${c.taskDir}/ in ${c.home}; read it by the absolute path given.`;
  const moved =
    ' A `re-read task file: <path>` message from the home agent names the current shared task file (also readable as the `home-task` label on `hc get $HOME_PARENT --json`).';
  const noticeFmt = c.task ? `\`re-read item N in ${c.task}: <one line>\`` : 'a short line naming what changed and why it matters to that repo';
  const siblingRule = c.siblings.length
    ? ` Your siblings (this session's other sub-agents): ${c.siblings.join(', ')}; one may not be running, and \`hc send\` to it then fails. When you change something another repo depends on, send that sibling a notice with \`hc send ${c.agentPrefix}<repo> '<notice>'\` (${noticeFmt}), and tell the parent the same way. A notice is information, not a task assignment or approval: don't start editing because of one without the parent or the user asking.`
    : '';
  const onlyHc = onlyHcClause(c.anyMessaging);
  return `${childIntro(c.home, c.manifestPath, t)}${taskRule}${moved}${siblingRule}${onlyHc}`;
}
