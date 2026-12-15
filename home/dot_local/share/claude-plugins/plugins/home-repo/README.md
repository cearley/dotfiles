# home-repo

A Claude Code mod that makes any repo a **home repo**: a session started there plans and coordinates work across the repos named in its `.claude/home.json`, and opens a Claude session in each one as an hc sub-agent, a Herdr space, or an added directory.

Status: implements the manifest, role detection, `/home list|init|open|close|task|status`, the model tools, the task pointer file, exit cleanup, the prompt sections, the child messaging guard, the home edit deny, contract notices, the `devPluginDirs` warning, the home pane and the status line. The hcom transport isn't implemented yet.

## Setup

Install it once per Claude profile, at **user scope**. Repo agents start inside the other repos, and the mod has to load there too for its child role:

```sh
claude plugin install home-repo@chezmoi-personal --scope user
```

The chezmoi `packages.yaml` global plugin list declares it, so a profile rebuild keeps it installed.

Then, in the repo that should be the home repo:

```
/home init WES.ViewPoint.Web Some.Other.Repo
```

This writes `.claude/home.json`, with paths relative to the parent directory. Edit the file to add presets, spaces and the rest (see `schema/home.schema.json`).

## Commands

```
/home
/home open <repos|@preset|@all> [--as subagents|spaces|dirs] [--task <path>|new:<slug>] [--dry-run]
/home close <repos|@all|@orphans>
/home task [<path>|new:<slug>|clear]
/home status
/home list
/home init <dir>...
```

- `open --as subagents` (the manifest's `defaults.as` when left out) starts each repo's agent as an `hc run --bg` child of this terminal, named `agentPrefix` + repo. A live one this terminal owns is reused; one another terminal owns is skipped, with a toast. `--as spaces` opens Herdr spaces or tabs. `--as dirs` only adds the directories.
- Every `open` also runs `/add-dir` for each repo whose `addDir` isn't `false`. It's queued on a 300 ms timer, because `/add-dir` can't run from inside a command hook. A repo this profile hasn't trusted raises a trust dialog and then an "Add directory" confirmation.
- Outside Herdr (no `HC_TERMINAL_ID`), an explicit `--as subagents` is an error that names `--as dirs`. `spaces`, or a default of `subagents`, falls back to `dirs` with a toast.
- `--dry-run` prints the `hc run` / `herdr-app do` argv and the `/add-dir` lines, and changes nothing. It doesn't create a `new:` task file.
- `@all` opens every repo; `@<preset>` opens a preset's repos and uses its `task` unless `--task` is given.

### The home pane and the status line

- Bare `/home` toggles the **home pane**: the manifest name, the transport and the task file (or `none`); a row per manifest repo with its agent as `/home list` shows it (`open tN`, `elsewhere tN`, `closed`, `?` when `hc ls` fails or outside Herdr) and hc's `status` for that terminal (`working`, `done`, ...); then the task file's counts per status and each item that isn't `done` (number, status, owner, outcome or item text). Where nothing draws (`claude -p`, the SDK) or the pane isn't placed, `/home` prints the `/home status` line instead and leaves no pane waiting.
- The **status line** under the prompt reads `home: 3/9 open · task 2 todo 1 doing 1 blocked`: owned live agents out of the manifest repos, and the task file's items that aren't done (`N done` once all are, `no items` when none parse). It's cleared when no agent is open and no task file is set. A sub-agent's status line names the terminal it reports to (`vp-web → t8f`); it never polls. An off session shows nothing.
- **Polling.** While the pane is open or a status line is shown, a 5 s `$.clock.every` rereads the state file, `hc ls --json` (3 s timeout) and the task file, then redraws both. A tick is skipped while the last one is still running, and a refresh that finishes after a newer one has started writes nothing. After 3 failed `hc ls` in a row the poll slows to 30 s, and returns to 5 s on the next success. It stops when the pane closes (`/home`, or its close mark) and the status line clears, and on every `session.end`. Where nothing draws (`claude -p`) there is no status line and no poll. A broken manifest doesn't stop `/home` from closing the pane. A first refresh runs 1 s after `session.start` (right after launch `hc get` may not show this process yet), and another after each `open`, `close` and `task`. Whether anything is shown is decided from the state file alone (a task path or a recorded agent), so a session with nothing open runs no process. The view is a `$.state` value (`types/index.d.ts`), and the timer handle is the only thing in module memory: after a reload or `/clear`, the pane's next draw or the next prompt starts a new poll, without holding up the prompt; a sub-agent's copy sets its status line again on its next prompt.
- **The task pointer.** Kept as the `home-task` label on the home terminal (`hc label <terminal> home-task=<path>`), read back with `hc get <terminal> --json`; a child reads its parent's the same way (`hc get $HOME_PARENT --json`), since it has no pointer of its own. `/home task` and `open --task` set it. A relative path resolves against the home repo and is stored physical. A missing file is an error. `new:<slug>` makes `<taskDir>/<YYYY-MM-DD>-<slug>.md` with a short stub, only if it's absent. On every change, each owned child gets `hc send <addr> 're-read task file: <path>'`. Children just started by the same `open` already have the path in their prompt, so they aren't sent it. `open` validates everything before it writes or starts anything: the targets, `--as` against Herdr, and the task file (read-only). It commits the task (stub, path, notices) only after the agents have started.
- **Task file format.** The parser (`hooks/domain/taskfile.ts`) reads a Markdown table whose header names `#` and `Status` (and optionally `Owner`, `Item`, `Outcome`), as viewpoint-home's `docs/tasks/` files do, or a numbered list such as `3. [doing] vp-web: item text — outcome` (`status:` and `owner:` labels work too). A status is one of `todo`, `doing`, `blocked`, `done`; in a list it needs a marker (`[doing]`, `` `doing` ``, `**doing**` or `status: doing`), so a bare word in prose doesn't count. Table rows win over list items with the same number, so a numbered preamble of rules above the table stays out. Any other line, and anything in a code fence, is skipped.

The model has the same three actions as tools: `mcp__home-repo__open`, `close` and `task`. The mod's own `tool.check` allows them without a prompt.

## Repo agents

Each child is started as `env <vars> <agent>`, Claude included. Its rules come from the mod's own `prompt.compose` section in the child session (`home-repo:child`, below) — the source of truth since 2026-12-14, so they can react to a manifest or `childMessaging` change later in the session. `--append-system-prompt <rules>` is added to the argv only as a fallback, checked per repo at `/home open` time: when the repo's effective `CLAUDE_CONFIG_DIR` (below) doesn't have `home-repo` installed at user scope (read from that profile's own `plugins/installed_plugins.json`), the rules travel in argv instead. The cost, unchanged from before: a child whose role check fails at runtime (e.g. `HOME_SELF` doesn't match) despite its profile having the mod composes no section and has no argv fallback either, so it has no rules that session. `hc run` children get the **hc server's** environment, not this session's, so the argv sets everything:

| Var | Value |
|---|---|
| `CLAUDE_CONFIG_DIR` | the repo's `CLAUDE_CONFIG_DIR` key, else the home session's; `env -u CLAUDE_CONFIG_DIR` when neither is set. The key's `~` and relative paths resolve against `$HOME`. A key that isn't an existing directory refuses the open, naming the repo. |
| `PATH` | this session's PATH without per-shell temp dirs (`$TMPDIR/…`, `/var/folders/…`), plugin caches and `~` entries, de-duplicated |
| `HOME_PARENT` | this terminal (`HC_TERMINAL_ID`) |
| `HOME_SELF` | the child's hc name |
| `HOME_MANIFEST` | this repo's `.claude/home.json` |

The agent program is `repo.agent` (default `claude`): a path as given, else the first file of that name on the cleaned PATH. A path containing `=` is refused, because `env` would read it as an assignment. `$.fs.stat` exposes no mode bits, so the exec bit isn't checked.

Every repo agent runs on the home session's profile; a repo that needs a different one keeps the per-repo `"CLAUDE_CONFIG_DIR"` key.

**`--disallowedTools SendMessage ListAgents` is dropped.** It also blocked a child from messaging its own Claude subagents, which breaks omc team and agent flows there. A narrower guard in the child replaces it, set by the manifest's `childMessaging`:
- `transport-only` (default): a `session.send` hook lets SendMessage reach `main`, an agent id `$.agent.list()` lists, a teammate (`<name>@<team>` or its name), or a name the Agent tool gave one of this session's agents while that agent is still listed. `$.agent.list()` carries no name for a plain subagent, so an `agent.spawn` hook records it, in memory only. After `/clear` or a mod reload (which a `--plugin-dir` rebuild triggers), a still-running agent is reachable by its agentId, not its name. Anything else (another session's name, `uds:`, `bridge:`) is refused with `home-repo: this is a home sub-agent; message other sessions only with <channel> (SendMessage stays for your own subagents and teammates)`. `ListAgents` is denied, since it lists other sessions; omc's `team` skill doesn't use it. `<channel>` is the active transport's `channel` (`hc send/hc wait` for hc), so the hcom extension supplies its own.
  The same refusal applies to `SendFile` (it goes to a peer session, `uds:` or `bridge:` without `session.send`) and to a structured SendMessage (a shutdown request or answer), through `tool.call`, for any recipient that isn't the session's own. Recipients are compared exactly as spelled: a ` [ref]` form (as ListAgents spells a peer session) is never stripped, so `helper [r7]` doesn't pass as the session's own `helper`. Each check fails closed: if `$.agent.list()` or the check itself throws, the send is refused. The `session.send` guard also covers other plugins' `$.session.send` from a child (their messages to other sessions are refused the same way), since that event can't tell a model's send from a plugin's acting for it.
- `any`: no guard and no `ListAgents` or `SendFile` deny. The argv prompt then drops the "only hc send" sentence.

A child reads the value from `HOME_MANIFEST` when its role is decided. When it can't read the manifest, it stays `transport-only`. When `hc ls` can't be asked to confirm the child (its name is `HOME_SELF`), the role stays child and its policy is frozen from that first decision; only the `hc ls` confirmation is asked again, by each later hook, and only a listing that shows another name turns it off. In auto mode the permission classifier may refuse a SendMessage to another session before the hook runs ("Unsanctioned Communication"); that is the engine's layer, not this mod's.

**Terminal ownership.** `HC_TERMINAL_ID` is trusted only after a check. `hc get <id> --json` must show this process as the terminal's foreground: either its pid, or its parent's pid when that parent isn't `claude` (a wrapper like `hcom claude`). The mod's own pid is what `sh -c 'echo $PPID'` prints, which I checked live against `hc get`. A nested `claude -p` run from Bash, or a session that inherited another terminal's id, fails the check. It's then treated as outside Herdr, with the reason in each message (`terminal t91 belongs to another session`), and its `session.end` kills nothing. The check runs when first needed, not at `session.start`: right after launch, `hc get` may not show the process yet. Only an accepted terminal is cached, so a refusal is asked again next time.

**Ownership and cleanup.** The only thing kept in module memory is the accepted terminal; a `/clear` starts a fresh instance, which re-derives everything. Every repo agent is started with the `home-repo=1` hc label (`hc-transport.ts`); owned agents are the live children of this terminal carrying it, read from `hc ls --json` each time. That way a manifest edited or broken mid-session leaks none, with no separate bookkeeping to keep in step.
- **hc kills them itself.** A `hc run --bg` child is `die_with_parent` by default (hc's own terminal lifecycle, not this mod's), and nothing this mod starts passes `--outlive-parent`, so every repo agent (and every helper the home agent starts with `hc run`, manifest repo or not) dies within the same cascade as this terminal, whatever ends it. This mod's `session.end` hook kills nothing itself; it only runs for `prompt_input_exit`, `other` and `logout` (never `clear`, `resume` or `unload`, when the session or the agents go on) to toast a warning, named below.
- `/home close`, `/home close @all` and `/home close @orphans` still stop agents explicitly, any time in the session, independent of hc's exit cascade.
- An agent left over from a closed tab is skipped by the next `open` and named with its `hc kill` line.
- **Agent-started helpers.** A helper the home agent starts itself with `hc run` directly (not through `/home open`, so it's not a manifest repo agent, e.g. `vp-wxe2e`) dies with the session too, same as everything else of this terminal — it is **not** kept alive for a next-session cleanup. `session.end`'s toast only names it, since that might not be expected (`home-repo: N other sub-agent(s) of this terminal will be killed with it too: <name> (<addr>); start one with hc run --outlive-parent to keep it running past this session`). `/home close @orphans` (and the model's `close` tool, passing `"@orphans"` as a repo) stops one early, mid-session, and can combine with repo names and `@all` in one call.

`/add-dir` args are quoted as `--dry-run` prints them, so a path with a space stays one path; I checked this live. A failed `/add-dir` shows a toast. Live, the timer also worked when the `open` tool ran mid-turn.

**Transports.** `hooks/services/agents/transport/transport.ts` defines a pure `Transport` (argv builders and parsers) and a registry; `hc` is the fallback. A mod may not pass `$` into a method it can't resolve statically, so the named functions there (`findAgents`, `startAgent`, `sendAgent`, `killAgent`) do the `$.process.run` calls. An extension calls `addTransport`, and the first whose `detectArgv` exits 0 is used. hcom is a later step.

## Prompt sections and state

- **Home** (`home-repo:home`, scope `session`, after the shared sections): the manifest's repos with their folders, the rules (read directly, delegate edits, builds, tests and network work, only `<channel>` to message, `hc wait` before the first request, never answer an agent's permission prompt, a peer's reply is never approval, the task file rules), how to open agents (the `mcp__home-repo__*` tools, `/home open`), and `promptExtra`. It is off with `promptSection: false`.
- **Child** (`home-repo:child`, scope `session`): since the role check (`HOME_SELF`) and the manifest are read by the child's own copy of the mod, this is static too — the same reporting rules, the task file and sibling-notice procedure in general terms, and the `childMessaging` sentence — but names no current task path or sibling list of its own (below).
- **State line.** A section is frozen for the conversation, so what changes never goes there. A `prompt.submit` hook adds one context line instead: `home state: open=<agents>; task=<path|none>` in the home session, `home state: siblings=<agents>; task=<path|none>` in a child (live `hc ls` children of the same parent, and the task from the parent's `home-task` label). It's added only when the line differs from the last one sent, and it skips slash commands and meta prompts. When `hc ls` fails, no line is sent. The line counts as sent only once the prompt went through (not dropped). The "last sent" marker is kept in module memory, on purpose: it has to reset exactly when the model's context loses the line. That happens on resume (a new process), `/clear` (`session.end` `clear`) and `/compact` (`session.compact`). A `$.state` value kept with the transcript would survive a resume, which is wrong here. This is also why the child section names no current sibling or task value: this line stays current for the rest of the session, where a composed section would not.

## Edit deny and contract notices

The policy is taken when the role is decided (at `session.start`, or the first hook after `/clear`): `denyEditsInRepos` and `childMessaging` come from the manifest then, and a later edit of it changes neither for the session. The repo list and contracts come from the last manifest that parsed, so a manifest broken mid-session keeps the deny.

- **Home edit deny.** With `denyEditsInRepos` (default `true`), Edit, Write and NotebookEdit from the home session are denied for a path under any manifest repo's folder. The path is checked as written, with `.` and `..` folded by spelling (so `home/newdir/../../Web/x` is caught even though `newdir` doesn't exist), and physical, including a file that doesn't exist yet. On a disk that ignores case (APFS by default; detected once by finding the home repo under its case-flipped name) both sides are folded with `normalize('NFC').toLowerCase()`, because a resolved case alias keeps the alias's spelling (`wes.viewpoint.web` is `WES.ViewPoint.Web`). A path is denied as unplaceable when an existing part resolves to nothing, when a stat fails and `$.fs.exists` doesn't say it's absent (a refusal), or when a missing part is a dangling symbolic link. `$.fs.stat` has no lstat mode, so the link check reads the parent's `$.fs.list` entry (`isLink`). When no manifest has parsed since the role was decided, edits are denied under the `workDir` the raw file still names, or else under the home repo's parent folder, except inside the home repo; paths elsewhere (memory files, `/tmp`) pass. The reason names the repo and `/home open <repo>`. This build has no MultiEdit tool. Bash writes aren't checked, as before. viewpoint-home keeps its settings `deny` as well.
- **The home manifest** (the home session's own `.claude/home.json`, a child's `HOME_MANIFEST`): an Edit, Write or NotebookEdit of it **asks** the user (`tool.check` `ask`), in either role and whatever `denyEditsInRepos` says, so "add repo X to home.json" can be approved. The reason says the change takes effect at the next session start, because the policy is read once per session.
- **Contract notices.** After a successful Edit or Write (in the home or a child) of a path matching a `contracts[].glob`, as written or physical (case-folded on a caseless disk), the mod sends `contract changed: <path> (edited by <who>).`, plus `Re-read the item in <task> that covers it.` when there's a task file. It goes to `agentPrefix`+`peer`, and from a child also to the parent; never to the sender itself. Globs match the absolute path: `**` is any run of characters, `*` is any run without `/`, and `?` is one character other than `/`. Only a glob starting with `/` or `**` is anchored at the start; any other matches at a folder boundary, so `ConfigFiles/X.json`, `*/ConfigFiles/X.json` and `*.json` all work. `parseManifest` refuses a contract without a glob or whose `peer` isn't a manifest repo. A notice that isn't delivered is a toast; the edit stands. The mapper-audit reminder stays in the viewpoint-home plugin.

## devPluginDirs

No API lists the loaded plugins, so a `plugin.register` hook records each plugin's root, name and provenance (`<name>@inline` for `--plugin-dir`). It sees only plugins admitted after this mod's module loaded. At `session.start` in the home role, for each `devPluginDirs` entry not seen as an `@inline` plugin:
- if its plugin.json name was seen with another provenance, the toast is definite: `<dir> is loaded as <name>@<marketplace>, not live; start with claude --plugin-dir <dir> to load it`;
- otherwise it says `<dir> may not be loaded live; …`, since the plugin may have registered before this mod.

When the hook saw no plugin at all, nothing is said. Live (2.1.345) the hook saw every plugin, its own included.

## Roles

The role is decided at `session.start`, or by the first hook that needs it, since `/clear` raises no `session.start`:

| Role | When | What loads |
|---|---|---|
| home | the session's root has `.claude/home.json` | `/home` and its subcommands; the `open`/`close`/`task` tools; the home section and state line; the edit deny; contract notices; the `devPluginDirs` warning |
| child | `HOME_PARENT` and `HOME_SELF` are set, this terminal isn't the parent, and its hc name is `HOME_SELF` (or `hc ls` can't be asked) | `/home` (it says whose sub-agent this is); the child section and state line; the messaging guard (`childMessaging`); the manifest edit ask; contract notices |
| off | neither | only `/home`, so `/home init` works |
| disabled | `HOME_REPO_DISABLE=1` | nothing: every hook passes its event on unchanged |

## Port of the original goldens

From `viewpoint-home/tests/vp.bats` (28 tests, 26 golden files). Tests: `tests/golden.test.ts` (G) and `tests/lifecycle.test.ts` (L). Foreign-owned agents are left out of sibling lists and notices. Every child argv drops ccenv (`ccenv with <profile>` becomes an explicit `CLAUDE_CONFIG_DIR`). It renames `VP_PARENT`/`VP_SELF` to `HOME_PARENT`/`HOME_SELF`, replaces `VP_TASK_FILE` with the `home-task` hc label and adds `HOME_MANIFEST`. It has no `--disallowedTools`. Its prompt names the manifest (name and path) where the original named a specific org and its repos, and it adds the `re-read task file` sentence. Lines that exec the home claude aren't compared: that argv no longer exists.

| Golden / bats test | Status | Where, or why |
|---|---|---|
| `list.txt` | changed | `/home list` is a table with agent state and effective `CLAUDE_CONFIG_DIR` (register.test.ts) |
| `spaces.txt` | changed | G `golden spaces`: same three decisions and `herdr-app do` argv. The `--argv` JSON is `env PATH=… CLAUDE_CONFIG_DIR=… claude`, with no ccenv. Calls: `herdr-app ls`, `hc get t1`, `hc get t2` |
| `no-spaces.txt` | changed | G `golden no-spaces`: `--as dirs` queues `/add-dir` on a timer; there's no home exec |
| `outside-herdr.txt` | changed | G `golden outside-herdr`: spaces or the default fall back to dirs, with a toast |
| `subagents-dry.txt` | changed | G `golden subagents-dry`: same `hc run` shape, with the renames above; only `hc ls` is called |
| `subagents-user-prompt.txt` | changed | G: the child argv with one repo has no sibling rule, but now ends with the hc-only messaging rule. The home `--append-system-prompt` passthrough is gone; the home section is `prompt.compose` (guards.test.ts) |
| `subagents-task-file.txt` | changed | G: `--task` names the file in each child prompt and in the pointer file, instead of `VP_TASK_FILE` |
| `subagents-live.txt` | changed | G: start one, skip another terminal's, reuse own; exit kills the owned two through `session.end`, not an EXIT trap. The skipped foreign `vp-web` is no longer in `vp-gearbox`'s sibling list. A reused child also hears about its new sibling |
| `subagents-run-fail.txt` | ported | G: hc's error is shown on the `hc run failed` line |
| `subagents-none.txt` | changed | G: reported in-session (`no sub-agent could be started or reused`), with no exit 1. A deliberate behaviour change |
| `subagents-sigint-home.txt` | changed | G: ctrl+c or `/exit` is `session.end` (`other`/`prompt_input_exit`), which kills every owned agent |
| `subagents-sigint-startup.txt` | dropped | No separate startup phase: the session is already running, and `session.end` kills whatever `hc ls` shows as owned, mid-open included |
| `err-task-file-missing.txt` | ported | G: `--task '<path>' does not exist` |
| `err-unknown-repo.txt` | ported | G: `unknown repo 'nope' (known: …)` |
| `err-subagents-no-repos.txt` | changed | G: `/home open needs at least one repo, @preset or @all (known: …)` |
| `err-subagents-no-herdr.txt` | changed | G: the error names `--as dirs` |
| `err-subagents-hcom.txt` | dropped | hcom is a later transport step; re-port it there |
| `hcom.txt`, `hcom-spaces.txt`, `hcom-plain-claude.txt`, `hcom-user-prompt.txt` | dropped | Same: the hcom step |
| `profile-match.txt`, `profile-none.txt`, `profile-other.txt`, `profile-override.txt`, `profile-mismatch.txt` | dropped | ccenv profiles and home-exec lines are gone. L's `effective CLAUDE_CONFIG_DIR` test replaces them |
| bats "dry runs only read" | ported | G `golden subagents-dry`: the dry run calls only `hc ls`, writes nothing and queues no `/add-dir` |
| bats "docs/repos.md lists the same repos" | dropped here | It moves to viewpoint-home with its manifest |

`tests/guards.test.ts` covers: own agents reached; other sessions, `uds:`, `bridge:` and ` [ref]` names refused, ` [ref]` never stripped; `ListAgents`, `SendFile` and structured SendMessage denied; fail closed on a failed `hc ls` or `$.agent.list()`; `childMessaging: any`, also taken only at the role decision; contract notices to the peer and the parent; the home edit deny (logical, physical, `..`, case aliases, unplaceable paths, `..` after a missing folder, dangling links and refused stats, a manifest broken mid-session or never parsed (workDir or the parent), the home manifest asking, and `denyEditsInRepos: false`); disabled, no manifest, or an inherited `HOME_PARENT` in another terminal (every new hook passes through, nothing is composed); the home section; the state line (once per change, again after `/compact` and `/clear`, not after a dropped prompt, none when `hc ls` fails, in either role); a later good `hc ls` turning a wrong-terminal child off; contract globs and validation; and `devPluginDirs`. It also checks `childMessaging: any` dropping the hc-only rule from the child prompt. That rule now ends every `transport-only` child prompt, single-repo children included.

`tests/lifecycle.test.ts` covers: a second open starts none; foreign and orphaned agents are skipped with a toast; `/clear` and resume keep the agents, exit kills them idempotently; `@us10042` equals the long form; `/home task` tells every child and writes the pointer file; a child opens nothing and has no tools; and `CLAUDE_CONFIG_DIR` resolution (repo key, home value, `-u`, and a refused key). Also covered: the tools with `tool.check` allow, close, status, argument errors and the PATH cleanup.

## Developing

The source lives in chezmoi (`dot_claude-plugin/plugin.json.tmpl`). To test it, assemble a copy, then validate and run the tests. `tests/harness.ts` is the hermetic world (the port of `tests/helpers.bash` and `tests/stubs`):

```sh
B=/tmp/home-repo-build; rm -rf $B; mkdir -p $B/.claude-plugin
cp -R hooks schema types tests README.md $B/
chezmoi execute-template < dot_claude-plugin/plugin.json.tmpl > $B/.claude-plugin/plugin.json
claude plugin validate $B && claude plugin test $B
```

`tests/ownership.test.ts` covers the review fixes: the terminal check, validate-before-write, state-file cleanup, the exit batch, quoting (one hard-coded shell-quoted dry-run line) and physical paths through symlinks.

A mod's `$` may be passed only to function declarations, not to arrow functions or methods (`claude plugin validate` refuses the module otherwise). Keep `$`-taking helpers as `function name($, …)`.

### Linting and typechecking

`hooks/` is the source; tests live separately in `tests/`, importing from `../hooks/...` (same split as `gearbox-data-events`). Tooling follows `chezmoi-tooling-guard`'s pattern (bun, biome, eslint, a local `tsc`), wired into the root `justfile`'s `*-ts` recipes, parameterized by plugin path:

```sh
just typecheck-ts home/dot_local/share/claude-plugins/plugins/home-repo
just eslint-ts home/dot_local/share/claude-plugins/plugins/home-repo
just format-check-ts home/dot_local/share/claude-plugins/plugins/home-repo
just lint-ts home/dot_local/share/claude-plugins/plugins/home-repo   # all three, plus the test suite
```

`eslint.config.mjs` lints only `hooks/**/*.{ts,tsx}` (not `tests/`), with the same `complexity: 10`/`max-lines: 100` rules as `chezmoi-tooling-guard`. Existing debt is grandfathered per file in `eslint-suppressions.json` (ESLint's suppressions feature: `--suppress-all` regenerates it; a file drops out once its violations are actually fixed). `hooks/tsconfig.typecheck.json` typechecks both `hooks/` and `../tests/`, against an ambient `claude-code` module copied by hand into `types/claude-code/` (gitignored — see the chezmoi `.gitignore` comment above the chezmoi-tooling-guard entry for how to regenerate it); `types/index.d.ts` itself, the plugin's own `$.state` contract, stays committed and untouched by that ignore rule.
