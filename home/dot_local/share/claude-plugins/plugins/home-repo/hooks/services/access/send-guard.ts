// The child role's messaging guard: a home sub-agent
// messages other sessions only with `hc send`/`hc wait`, so SendMessage,
// SendFile and ListAgents may reach only this session's own agents. Off
// when the manifest says `childMessaging: "any"`.

import type { EngineInterface } from 'claude-code';
import { mayMessage, sendRefused } from './guards';
import { getPolicy, ready } from '../session/session';
import { hcTransport } from '../agents/transport/hc-transport';
import { pickTransport } from '../agents/transport/transport';

// The transport's channel when the guard is on (childMessaging
// "transport-only", also when the manifest couldn't be read), else undefined.
export async function childGuard($: EngineInterface): Promise<string | undefined> {
  if (getPolicy().childMessaging === 'any') return undefined;
  return (await pickTransport($, hcTransport)).channel;
}

// A child sending to `to` by SendMessage or SendFile: the refusal, if any.
export async function refuseSend($: EngineInterface, to: unknown): Promise<string | undefined> {
  if ((await ready($)).kind !== 'child') return undefined;
  const channel = await childGuard($);
  if (!channel || (typeof to === 'string' && (await mayMessage($, to)))) return undefined;
  return sendRefused(channel);
}
