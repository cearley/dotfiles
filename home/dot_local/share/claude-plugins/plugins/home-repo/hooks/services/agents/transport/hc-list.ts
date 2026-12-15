import type { EngineInterface } from 'claude-code';
import { type HcTerminal, parseHcList } from '../../../domain/hc';

// Every hc terminal (home sessions, repo agents, plain shells): used for the
// role/ownership checks and `/home list`, not only the hc transport's own
// agent bookkeeping.
export async function hcList($: EngineInterface): Promise<HcTerminal[] | undefined> {
  const run = await $.process.run(['hc', 'ls', '--json']).catch(() => undefined);
  return run?.exitCode === 0 ? parseHcList(run.stdout) : undefined;
}
