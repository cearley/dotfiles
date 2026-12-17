import type { BoxProps, ElementConstructor, RenderElement, TextProps } from 'claude-code';
import type { HomeView } from '../../types';
import { STATUSES } from '../domain/taskfile';
import { needsAttention, taskSummary } from '../domain/view';

// The home pane (`/home` toggles it): the manifest, its repo agents and the
// task file's items. register.ts polls, writes the view to $.state (its VIEW
// atom, which the state scan needs in that file) and passes it here.

type Ui = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps> };

export function drawPane({ Box, Text }: Ui, v: HomeView | null): RenderElement {
  if (!v) return <Text dimColor>Reading hc ls and the task file...</Text>;
  if (v.problem) {
    return (
      <Box flexDirection="column">
        <Text bold>{v.name}</Text>
        <Text color="error">{v.problem}</Text>
      </Box>
    );
  }
  const width = Math.max(0, ...v.repos.map((r) => r.repo.length));
  const pending = v.items.filter((i) => i.status !== 'done');
  const counts = STATUSES.map((s) => `${v.counts[s]} ${s}`).join(' · ');
  return (
    <Box flexDirection="column">
      <Text bold wrap="truncate-end">
        {v.name} · via {v.transport}
      </Text>
      <Text dimColor wrap="truncate-middle">
        task: {v.task ?? 'none'}
      </Text>
      {v.noTerminal && (
        <Text dimColor wrap="truncate-end">
          not in Herdr ({v.noTerminal})
        </Text>
      )}
      <Text bold>
        Sub-agents {v.noTerminal ? '?' : (v.open ?? '?')}/{v.repos.length} open{v.open === null ? ` (${v.transport} ls failed)` : ''}
      </Text>
      {v.repos.map((r) => (
        <Text color={needsAttention(r.status) ? 'error' : undefined} dimColor={!needsAttention(r.status) && r.agent === 'closed'} wrap="truncate-end">
          {r.repo.padEnd(width)} {r.agent}
          {r.status ? ` ${r.status}` : ''}
        </Text>
      ))}
      {v.task && <Text bold>Tasks: {v.taskError ? v.taskError : v.items.length ? counts : taskSummary(v)}</Text>}
      {pending.map((i) => (
        <Text color={i.status === 'blocked' ? 'error' : undefined} wrap="truncate-end">
          {String(i.n).padStart(2)} {i.status.padEnd(7)} {i.owner ? `${i.owner}: ` : ''}
          {i.outcome || i.text}
        </Text>
      ))}
    </Box>
  );
}
