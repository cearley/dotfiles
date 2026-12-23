import type { EngineInterface } from 'claude-code';
import { chezmoiSourceRoot, escapeRe } from './env';
import type { Verdict } from './verdict';

// skills/ and rules/ are the one namespace claude-tooling.md documents as
// *wholly* symlinked from the chezmoi source -- every real file there should
// have a source-tree counterpart. `chezmoi managed` can only ever flag a path
// it already has a mapping for, so it's structurally blind to "this new file
// should have been created in the source instead" -- this fills that gap for
// just these two subtrees. Everything else under .claude*/ (settings.json,
// plugins/, projects/, plans/) is legitimately profile-local, so flagging an
// unmanaged file there would just be noise (see managed-path.ts's inScope).
function isSkillsOrRulesPath(realPath: string, home: string): boolean {
  return new RegExp(`^${escapeRe(home)}/\\.claude[^/]*/(skills|rules)/`).test(realPath);
}

export async function unmanagedSkillsOrRulesVerdict($: EngineInterface, realPath: string, home: string): Promise<Verdict | undefined> {
  if (!isSkillsOrRulesPath(realPath, home)) return undefined;
  const root = await chezmoiSourceRoot($);
  const hint = root ? `${root}/dot_claude/skills/ or ${root}/dot_claude/rules/` : 'dot_claude/skills/ or dot_claude/rules/ in the chezmoi source tree';
  return {
    decision: 'ask',
    reason: `${realPath} is under a skills/ or rules/ directory, which chezmoi fully owns via symlink from its source tree, but chezmoi doesn't recognize this specific file -- likely created directly here instead of in the source. If it should persist and sync across profiles/machines, create it in ${hint} instead, then chezmoi apply.`,
  };
}
