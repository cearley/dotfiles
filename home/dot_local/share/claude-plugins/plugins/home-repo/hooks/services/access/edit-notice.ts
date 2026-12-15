// Contract notices: after a successful edit of a contracts[].glob
// path, `hc send` the peer and, from a child, the parent.

import type { EngineInterface } from 'claude-code';
import { resolvePath, type Manifest } from '../../domain/manifest';
import type { Role } from '../../domain/role';
import { contractNotice, contractPeers, physical } from '../../domain/edits';
import { toast } from '../session/ctx';
import { childManifest, ensureOwner, getLastGood, getRoot, isCaseless, loadManifest } from '../session/session';
import { readTaskLabel } from '../task';
import { hcTransport } from '../agents/transport/hc-transport';
import { pickTransport, sendAgent } from '../agents/transport/transport';

async function refreshManifestForNotice($: EngineInterface, r: Role): Promise<Manifest | undefined> {
  if (r.kind === 'home') await loadManifest($);
  else await childManifest($);
  return getLastGood();
}

async function currentTask($: EngineInterface, r: Role): Promise<string | undefined> {
  if (r.kind === 'child') return readTaskLabel($, r.parent);
  if (r.kind === 'home') return readTaskLabel($, (await ensureOwner($)).terminal);
  return undefined;
}

async function deliverNotice($: EngineInterface, to: readonly string[], text: string): Promise<void> {
  const transport = await pickTransport($, hcTransport);
  const failed: string[] = [];
  for (const t of to) if (!(await sendAgent($, transport, t, text))) failed.push(t);
  if (failed.length) toast($, `home-repo: contract notice not delivered to ${failed.join(', ')}`);
}

// After a successful edit of a contracts[].glob path: `hc send` the peer
// and, from a child, the parent. Never to itself; failures are a toast.
export async function noticeContract($: EngineInterface, path: string, r: Role): Promise<void> {
  const m = await refreshManifestForNotice($, r);
  if (!m) return;
  const self = r.kind === 'child' ? r.self : undefined;
  const logical = resolvePath(path, getRoot(), (await $.env.get('HOME')) ?? '');
  const paths = [logical, (await physical($, logical)) ?? logical];
  const peers = contractPeers(m, paths, isCaseless()).filter((p) => p !== self);
  if (!peers.length) return;
  const task = await currentTask($, r);
  const to = r.kind === 'child' ? [...peers, r.parent] : peers;
  await deliverNotice($, to, contractNotice(path, self ?? `${m.name}'s home session`, task));
}
