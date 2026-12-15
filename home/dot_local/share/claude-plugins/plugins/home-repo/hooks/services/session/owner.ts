import type { EngineInterface } from 'claude-code';
import { run } from '../agents/transport/transport';

// Is HC_TERMINAL_ID really this session's terminal (plan R12)? A nested
// `claude -p` from Bash inherits its parent's id, and an hcom-launched iTerm
// session can carry the launcher's. Accept the id only when that terminal's
// foreground process is this one: its pid, or its parent's when the parent
// is a wrapper (hcom claude), not another claude.
// `sh -c 'echo $PPID'` run by $.process.run prints the Claude Code process's
// pid (checked live: it equals `hc get`'s foreground.pid for the session).

export type Owner = { terminal?: string; why?: string };

type HcGet = { foreground?: { pid?: number; argv?: string[] } };

async function num($: EngineInterface, script: string): Promise<number | undefined> {
  const r = await run($, ['sh', '-c', script], { timeoutMs: 3000 });
  const n = Number.parseInt(r.stdout.trim(), 10);
  return r.exitCode === 0 && Number.isFinite(n) ? n : undefined;
}

export async function checkOwner($: EngineInterface, id: string | undefined): Promise<Owner> {
  if (!id) return { why: '$HC_TERMINAL_ID is unset' };
  const got = await run($, ['hc', 'get', id, '--json'], { timeoutMs: 3000 });
  let fg: HcGet['foreground'];
  try {
    fg = (JSON.parse(got.stdout) as HcGet).foreground;
  } catch {
    fg = undefined;
  }
  if (got.exitCode !== 0 || !fg?.pid) {
    const detail = `${got.stderr || got.stdout}`.trim().slice(0, 160);
    return { why: `terminal ${id} can't be checked (hc get exit ${got.exitCode}${detail ? `: ${detail}` : ''})` };
  }
  const me = await num($, 'echo $PPID');
  if (fg.pid === me) return { terminal: id };
  const parent = await num($, 'ps -o ppid= -p $PPID');
  const head = (fg.argv?.[0] ?? '').split('/').pop();
  if (parent !== undefined && fg.pid === parent && head !== 'claude') return { terminal: id };
  return { why: `terminal ${id} belongs to another session` };
}
