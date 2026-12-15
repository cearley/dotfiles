// hc terminals: the shape `hc ls --json` returns, and pure readings of it.
// Actually listing them (a process call) is services/agents/transport/hc-list.ts;
// starting, messaging and stopping repo agents is the hc transport,
// services/agents/transport/hc-transport.ts.

// `state`: live, finished, ...; `status`: what the agent in it is doing
// (working, done, ...), when hc knows.
export type HcTerminal = { address: string; name?: string; parent?: string; state?: string; status?: string; cwd?: string; labels?: Record<string, string> };

export function parseHcList(stdout: string): HcTerminal[] | undefined {
  try {
    const parsed = JSON.parse(stdout) as { terminals?: HcTerminal[] };
    return parsed.terminals ?? [];
  } catch {
    return undefined;
  }
}

// How a repo agent named `name` stands relative to this terminal.
export function agentState(list: HcTerminal[] | undefined, name: string, self: string | undefined): string {
  if (!list) return '?';
  const t = list.find((x) => x.name === name && x.state === 'live');
  if (!t) return 'closed';
  return t.parent && t.parent === self ? `open ${t.address}` : `elsewhere ${t.address}`;
}
