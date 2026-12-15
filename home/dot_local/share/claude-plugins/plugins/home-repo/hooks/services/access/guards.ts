// Guards for the child role: a home sub-agent messages other sessions only
// with `hc send`/`hc wait`, so the SendMessage tool (the `session.send`
// event) and ListAgents may reach only this session's own agents, keeping
// SendMessage for the child's own Claude subagents and teammates. Off when
// the manifest says `childMessaging: "any"`. Pure but for `$` in the
// function declarations.

import type { EngineInterface } from 'claude-code';

// `channel` is the active transport's (Transport.channel), e.g. 'hc send/hc wait'.
export function sendRefused(channel: string): string {
  return `home-repo: this is a home sub-agent; message other sessions only with ${channel} (SendMessage stays for your own subagents and teammates)`;
}

export function listRefused(channel: string): string {
  return `home-repo: this is a home sub-agent; ListAgents lists other sessions, which it messages only with ${channel}. Address your own subagents by the name you gave them or their agentId, teammates by name, and the main conversation as "main".`;
}

type Listed = { id: string; teammateId?: string; name?: string };

// The names the Agent tool gave this process's agents (`name` → agentId).
// $.agent.list() may carry no name for a plain subagent (seen live on
// 2.1.345), so a listed name is honoured when present and the agent.spawn
// hook records it. In memory only: a fresh module instance (after /clear)
// starts empty, and a name is honoured only while its agent is still listed,
// so a stale name can't fall through to another session that carries it.
export const ownNames = new Map<string, string>();

// Compared exactly as spelled: a ` [ref]` form (as ListAgents spells a peer
// session) is never stripped, so `helper [r7]` can't pass as own `helper`.
export function isOwnRecipient(to: string, agents: readonly Listed[], names: ReadonlyMap<string, string>): boolean {
  if (to === 'main') return true;
  const named = names.get(to);
  return agents.some(
    (a) =>
      a.id === to ||
      a.id === named ||
      (a.name !== undefined && a.name === to) ||
      (a.teammateId !== undefined && (a.teammateId === to || a.teammateId.split('@')[0] === to)),
  );
}

export async function mayMessage($: EngineInterface, to: string): Promise<boolean> {
  return isOwnRecipient(to, await $.agent.list(), ownNames);
}
