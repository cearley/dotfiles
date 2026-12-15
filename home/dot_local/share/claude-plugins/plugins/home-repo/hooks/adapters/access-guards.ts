// Child role: SendMessage reaches only this session's own agents; other
// sessions get `hc send`. ListAgents (which lists other sessions) is off.
// Home: deny edits under a manifest repo; notify a contract's peer after a
// successful edit; a manifest edit asks the user instead.

import type { On } from 'claude-code';
import { deniedEdit, manifestAsk } from '../services/access/edit-guard';
import { noticeContract } from '../services/access/edit-notice';
import { EDIT_TOOLS, editPath } from '../domain/edits';
import { toast } from '../services/session/ctx';
import { listRefused, ownNames, sendRefused } from '../services/access/guards';
import { childGuard, refuseSend } from '../services/access/send-guard';
import { ready } from '../services/session/session';

export function registerAccessGuards(on: On): void {
  on('agent.spawn', async ($, e, next) => {
    const r = await next(e);
    if (e.name && r.agentId) ownNames.set(e.name, r.agentId);
    return r;
  }).catch(($, e, next) => next(e));
  // Off with childMessaging "any".
  on('session.send', async ($, e, next) => {
    const reason = await refuseSend($, e.to);
    return reason ? { isDelivered: false as const, reason } : next(e);
  }).catch(($, e, next) => (next.called ? next(e) : { isDelivered: false as const, reason: `${sendRefused('hc send/hc wait')} [its check failed]` }));
  on('tool.call', { tool: 'ListAgents' }, async ($, e, next) => {
    if ((await ready($)).kind !== 'child') return next(e);
    const channel = await childGuard($);
    return channel ? { deny: listRefused(channel) } : next(e);
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `${listRefused('hc send/hc wait')} [its check failed]` }));
  // SendFile goes to a peer session (or uds:/bridge:) without session.send;
  // a structured SendMessage (a shutdown request or answer) is refused here
  // too, ahead of the tool, for a recipient that isn't this session's own.
  on('tool.call', { tool: 'SendFile' }, async ($, e, next) => {
    const deny = await refuseSend($, e.to);
    return deny ? { deny } : next(e);
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `${sendRefused('hc send/hc wait')} [its check failed]` }));
  on('tool.call', { tool: 'SendMessage' }, async ($, e, next) => {
    const deny = typeof e.message === 'string' ? undefined : await refuseSend($, e.to);
    return deny ? { deny } : next(e);
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `${sendRefused('hc send/hc wait')} [its check failed]` }));

  // Home: deny edits under a manifest repo. Home or child: after a
  // successful edit of a contract file, notify its peer. Bash writes are not
  // checked. Manifest edits ask (tool.check below).
  on('tool.call', { tool: EDIT_TOOLS }, async ($, e, next) => {
    const r = await ready($);
    const path = editPath(e as { file_path?: unknown; notebook_path?: unknown });
    if (r.kind === 'off' || !path) return next(e);
    const deny = await deniedEdit($, path, r);
    if (deny) return { deny };
    const res = await next(e);
    if (res.deny === undefined && !res.isError) await noticeContract($, path, r).catch(() => toast($, 'home-repo: the contract notice failed'));
    return res;
  }).catch(($, e, next) => (next.called ? next(e) : { deny: 'home-repo: its edit check failed; retry, or set HOME_REPO_DISABLE=1' }));

  // Home or child: an edit of the home manifest asks the user. A tool.check
  // for one of the plugin's own $.fs calls (`op`) is not a tool's.
  on('tool.check', { tool: EDIT_TOOLS }, async ($, e, next) => {
    const r = await ready($);
    const path = e.op ? undefined : editPath((e.input ?? {}) as { file_path?: unknown; notebook_path?: unknown });
    const reason = r.kind === 'off' || !path ? undefined : await manifestAsk($, path, r);
    return reason ? { decision: 'ask' as const, reason } : next(e);
  }).catch(($, e, next) => (next.called ? next(e) : { decision: 'ask' as const, reason: 'home-repo: its manifest check failed' }));
}
