import type { EngineInterface, ProcessRunInit, ProcessRunResult } from 'claude-code';
import type { HcTerminal } from '../../../domain/hc';

// How repo agents are started, found, messaged and stopped. A Transport is
// pure: it builds argv and parses output. The named functions below make the
// `$.process.run` calls (a mod may not hand `$` to a method it can't see
// statically). `hc` (./hc-transport.ts) is always there and is the fallback; an
// extension (hcom, a later step) adds itself with addTransport, and
// pickTransport takes the first whose detectArgv exits 0. Strategy + registry.

export type StartSpec = { name: string; cwd: string; argv: readonly string[]; labels?: Record<string, string> };
export type Started = { address: string } | { error: string };
export type RunOut = Pick<ProcessRunResult, 'exitCode' | 'stdout' | 'stderr'>;

export interface Transport {
  readonly id: string;
  // How a home sub-agent messages other sessions on this transport, for
  // the child guard's refusal and the child prompt (e.g. 'hc send/hc wait').
  readonly channel: string;
  // Exits 0 when this session should use it; undefined means always.
  readonly detectArgv?: readonly string[];
  readonly listArgv: readonly string[];
  parseList(stdout: string): HcTerminal[] | undefined;
  startArgv(spec: StartSpec): string[];
  parseStart(run: RunOut): Started;
  sendArgv(to: string, text: string): string[];
  killArgv(address: string): string[];
  // Whether the agent is gone after killArgv ran.
  parseKill(run: RunOut): boolean;
}

const registry: Transport[] = [];

export function addTransport(t: Transport): void {
  if (!registry.some((x) => x.id === t.id)) registry.push(t);
}

export async function run($: EngineInterface, argv: readonly string[], init?: ProcessRunInit): Promise<RunOut> {
  return $.process.run(argv, init).catch((err: Error) => ({ exitCode: -1, stdout: '', stderr: err.message }));
}

export async function pickTransport($: EngineInterface, fallback: Transport): Promise<Transport> {
  for (const t of registry) {
    if (t === fallback) continue;
    if (!t.detectArgv || (await run($, t.detectArgv)).exitCode === 0) return t;
  }
  return fallback;
}

// Every terminal the transport knows, or undefined when it can't be asked
// (`init.timeoutMs` bounds a poll's ask).
export async function findAgents($: EngineInterface, t: Transport, init?: ProcessRunInit): Promise<HcTerminal[] | undefined> {
  const r = await run($, t.listArgv, init);
  return r.exitCode === 0 ? t.parseList(r.stdout) : undefined;
}

export async function startAgent($: EngineInterface, t: Transport, spec: StartSpec): Promise<Started> {
  return t.parseStart(await run($, t.startArgv(spec)));
}

export async function sendAgent($: EngineInterface, t: Transport, to: string, text: string): Promise<boolean> {
  return (await run($, t.sendArgv(to, text))).exitCode === 0;
}

export async function killAgent($: EngineInterface, t: Transport, address: string): Promise<boolean> {
  return t.parseKill(await run($, t.killArgv(address)));
}
