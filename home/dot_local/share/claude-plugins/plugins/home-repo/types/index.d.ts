// home-repo's contract: the $.state values the home pane draws from.

export type HomeTaskStatus = 'todo' | 'doing' | 'blocked' | 'done';

// One numbered item of the shared task file (hooks/domain/taskfile.ts).
export type HomeTaskItem = { n: number; owner: string; status: HomeTaskStatus; text: string; outcome: string };

// One manifest repo: its agent as `/home list` shows it (open tN, elsewhere
// tN, closed, ?) and the hc `status` of that terminal (working, done, ...).
export type HomeRepoRow = { repo: string; agent: string; status: string | null };

// What the pane draws: built by each poll in the home role (hooks/ui/view-compute.ts).
export type HomeView = {
  name: string;
  transport: string;
  task: string | null;
  // Why there is no terminal (not in Herdr, another session's), else null.
  noTerminal: string | null;
  // Owned live agents; null when the transport's list failed.
  open: number | null;
  repos: HomeRepoRow[];
  items: HomeTaskItem[];
  counts: Record<HomeTaskStatus, number>;
  // The task file is set but can't be read.
  taskError: string | null;
  // The manifest's problems, when it doesn't parse.
  problem: string | null;
};

declare module 'claude-code' {
  interface PluginState {
    'home-repo': { view: Shaped<HomeView | null> };
  }
}
