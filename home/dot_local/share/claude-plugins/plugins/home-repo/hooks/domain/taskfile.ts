import type { HomeTaskItem, HomeTaskStatus } from '../../types';

// The shared task file's items, for the pane and the status line. Pure and
// tolerant: numbered items, each with an owner, a status (todo, doing,
// blocked, done) and a one-line outcome, written either as a Markdown table
// with a header naming its columns (`| # | Owner | Status | Item | Outcome |`)
// or as a numbered list (`3. [doing] vp-web: item text — outcome`), whose
// status needs a marker: `[doing]`, `` `doing` ``, `**doing**` or `status:`.
// Once the file has such a table, its rows win over list items of the same
// number (a numbered preamble of rules stays out). A line that doesn't read
// as an item is skipped, as is anything in a code fence.

export const STATUSES: readonly HomeTaskStatus[] = ['todo', 'doing', 'blocked', 'done'];

type Columns = { n: number; owner: number; status: number; text: number; outcome: number };

// `**doing**`, `` `done` ``, `Doing (2026-12-10)`: the first word, if it is a status.
function statusOf(cell: string): HomeTaskStatus | undefined {
  const word = cell
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(' ')[0];
  return STATUSES.find((s) => s === word);
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));
}

function header(row: string[]): Columns | undefined {
  const at = (re: RegExp) => row.findIndex((c) => re.test(c.toLowerCase().replace(/[*_`]/g, '').trim()));
  const cols = {
    n: at(/^(#|n|no\.?|num|number)$/),
    owner: at(/^owner/),
    status: at(/^status$/),
    text: at(/^(item|task|what|description)$/),
    outcome: at(/^outcome/),
  };
  return cols.n >= 0 && cols.status >= 0 ? cols : undefined;
}

function number(cell: string | undefined): number | undefined {
  const m = /^\**\s*(\d+)\s*\**$/.exec(cell ?? '');
  return m ? Number(m[1]) : undefined;
}

const LIST = /^\s*(?:[-*+]\s+)?(\d+)[.)]\s+(.+)$/;
const MARKED = /(?:\[|`|\*\*|\bstatus:\s*)(todo|doing|blocked|done)\b/i;
const OWNER = /\bowner:\s*([^;,|]+)/i;
const OUTCOME = /\s(?:—|--|->|→)\s|\boutcome:\s*/i;

function listItem(n: number, rest: string, prefix: string): HomeTaskItem | undefined {
  const st = MARKED.exec(rest);
  const status = st ? statusOf(st[1] as string) : undefined;
  if (!status) return undefined;
  const cut = OUTCOME.exec(rest);
  const head = cut ? rest.slice(0, cut.index) : rest;
  const outcome = cut ? rest.slice(cut.index + cut[0].length).trim() : '';
  const named = OWNER.exec(head)?.[1]?.trim();
  const prefixed = prefix ? new RegExp(`(?:^|[\\s(\\[])(${prefix.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}[A-Za-z0-9_-]+)`).exec(head)?.[1] : undefined;
  const text = head
    .replace(MARKED, '')
    .replace(OWNER, '')
    .replace(/^[\s\]`*:;,-]+/, '')
    .trim();
  return { n, owner: named ?? prefixed ?? '', status, text, outcome };
}

export function parseTaskFile(text: string, prefix = ''): HomeTaskItem[] {
  const rows: HomeTaskItem[] = [];
  const listed: HomeTaskItem[] = [];
  let cols: Columns | undefined;
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.trim().startsWith('|')) {
      const row = cells(line);
      if (row.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) continue;
      const n = cols ? number(row[cols.n]) : undefined;
      if (cols && n !== undefined) {
        const status = statusOf(row[cols.status] ?? '');
        const cell = (i: number) => (i >= 0 ? (row[i] ?? '') : '');
        if (status) rows.push({ n, owner: cell(cols.owner), status, text: cell(cols.text), outcome: cell(cols.outcome) });
      } else if (n === undefined) cols = header(row) ?? cols;
    } else {
      cols = line.trim() === '' ? cols : undefined;
      const m = LIST.exec(line);
      const item = m && listItem(Number(m[1]), m[2] as string, prefix);
      if (item) listed.push(item);
    }
  }
  const items: HomeTaskItem[] = [];
  for (const i of [...rows, ...listed]) if (!items.some((x) => x.n === i.n)) items.push(i);
  return items;
}

export function countStatuses(items: readonly HomeTaskItem[]): Record<HomeTaskStatus, number> {
  const counts: Record<HomeTaskStatus, number> = { todo: 0, doing: 0, blocked: 0, done: 0 };
  for (const i of items) counts[i.status] += 1;
  return counts;
}
