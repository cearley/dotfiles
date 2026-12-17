import type { EngineInterface } from 'claude-code';

// The model's tools, mirroring /home open, close and task (plan decision 10:
// agents may open repo agents themselves). Listed as mcp__home-repo__<name>
// and allowed without a prompt by the mod's own tool.check hook (S4).

const repos = {
  type: 'array',
  items: { type: 'string' },
  minItems: 1,
  description: 'Manifest repo names, @<preset>, or @all (see /home list).',
};

export async function registerTools($: EngineInterface): Promise<void> {
  await $.tool.register({
    name: 'open',
    description:
      'Open repo agents for this home repo, as /home open does: hc sub-agents of this terminal (default), Herdr spaces, or only /add-dir. Reuses agents this terminal already owns; skips ones another terminal owns. Returns what it did, one line per repo.',
    isDeferred: false, // used at the start of most home sessions; skip the ToolSearch round-trip
    inputSchema: {
      type: 'object',
      properties: {
        repos,
        as: { enum: ['subagents', 'spaces', 'dirs'], description: "How to open them; the manifest's defaults.as when left out." },
        task: { type: 'string', description: 'Shared task file: a path (relative to the home repo) or new:<slug>.' },
        dryRun: { type: 'boolean', description: 'Print the commands and start nothing.' },
      },
      required: ['repos'],
      additionalProperties: false,
    },
  });
  await $.tool.register({
    name: 'close',
    description:
      "Stop repo sub-agents this terminal owns, as /home close does. '@orphans' also stops helpers the agent started itself outside the manifest. Spaces are left alone.",
    inputSchema: {
      type: 'object',
      properties: { repos: { ...repos, description: `${repos.description} '@orphans' stops this terminal's other live children too.` } },
      required: ['repos'],
      additionalProperties: false,
    },
  });
  await $.tool.register({
    name: 'task',
    description:
      'Show or set the shared task file, as /home task does: a path (relative to the home repo), new:<slug> to create <taskDir>/<date>-<slug>.md, or clear. Every owned sub-agent is told the new path.',
    inputSchema: { type: 'object', properties: { task: { type: 'string' } }, additionalProperties: false },
  });
}

// The model's tools answer in the shape their catch handler needs too.
export function toolFailed() {
  return { deny: 'home-repo: the tool failed; try the /home command' };
}

export function toolAnswer(text: string) {
  return { result: text, content: [{ type: 'text' as const, text }] };
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

// A tool call's input as the words the command would get.
export function toolWords(name: string, e: unknown): string[] {
  const input = (typeof e === 'object' && e !== null ? e : {}) as Record<string, unknown>;
  if (name === 'task') return typeof input.task === 'string' && input.task ? [input.task] : [];
  const words = strs(input.repos);
  if (name !== 'open') return words;
  if (typeof input.as === 'string') words.push('--as', input.as);
  if (typeof input.task === 'string' && input.task) words.push('--task', input.task);
  if (input.dryRun === true) words.push('--dry-run');
  return words;
}
