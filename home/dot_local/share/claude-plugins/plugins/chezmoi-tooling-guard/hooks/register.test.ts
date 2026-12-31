import { expect, test } from 'claude-code/testing';

const HOME = '/Users/x';
const SRC = '/Users/x/dotfiles/home';

function run(stdout: string, exitCode = 0) {
  return { value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } };
}

function envMocks(on: any, managed: Record<string, string>) {
  on('tool.check', () => ({ decision: 'allow' }));
  on('process.run', (_: unknown, e: { argv: readonly string[] }) => {
    const [cmd, ...rest] = e.argv;
    if (cmd === 'printenv' && rest[0] === 'HOME') return run(`${HOME}\n`);
    if (cmd === 'chezmoi' && rest[0] === 'source-path' && rest.length === 1) return run(`${SRC}\n`);
    if (cmd === 'chezmoi' && rest[0] === 'managed') {
      const path = rest[rest.length - 1];
      return path in managed ? run(`${path}\n`) : run('', 1);
    }
    if (cmd === 'chezmoi' && rest[0] === 'source-path') {
      const path = rest[rest.length - 1];
      return path in managed ? run(`${managed[path]}\n`) : run('', 1);
    }
    throw new Error(`unexpected argv ${JSON.stringify(e.argv)}`);
  });
}

function fsMocks(on: any, files: Record<string, string> = {}) {
  on('fs.stat', (_: unknown, e: { path: string }) => ({ value: { kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false, realPath: e.path } }));
  on('fs.read', (_: unknown, e: { path: string }) => (e.path in files ? { value: files[e.path] } : Promise.reject(new Error('not found'))));
}

test('Write to a managed non-settings file is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('deny');
});

test('Write to a file from an external names the external, not a source path that does not exist', async ($, on) => {
  const target = `${HOME}/.claude/skills/some-external/SKILL.md`;
  const missing = `${SRC}/dot_claude/skills/SKILL.md`;
  envMocks(on, { [target]: missing });
  on('fs.stat', (_: unknown, e: { path: string }) =>
    e.path === missing ? Promise.reject(new Error('not found')) : { value: { kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false, realPath: e.path } },
  );

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('deny');
  expect(result.reason).toContain('.chezmoiexternal.toml.tmpl');
  expect(result.reason).not.toContain(missing);
});

test('Write of a managed settings.json is always denied', async ($, on) => {
  const target = `${HOME}/.claude-work/settings.json`;
  // Real chezmoi returns the modify_ script as settings.json's source, not
  // the sibling .claude-settings.json -- confirmed live while verifying this
  // fix.
  envMocks(on, { [target]: `${SRC}/dot_claude-work/modify_settings.json.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('deny');
  expect(result.reason).toContain('modify_ merge model');
});

test('Edit of settings.json touching a managed key is denied', async ($, on) => {
  const target = `${HOME}/.claude-work/settings.json`;
  envMocks(on, { [target]: `${SRC}/dot_claude-work/modify_settings.json.tmpl` });
  fsMocks(on, {
    [target]: JSON.stringify({
      permissions: { ask: ['Bash(git push *)'] },
      other: 1,
      _chezmoiManaged: JSON.stringify({ permissions: {} }),
    }),
  });

  const result = await $.tool.check({
    tool: 'Edit',
    input: { file_path: target, old_string: '"permissions"', new_string: '"permissions2"' },
  });

  expect(result.decision).toBe('deny');
});

test('Edit of settings.json touching an unmanaged key is left alone', async ($, on) => {
  const target = `${HOME}/.claude-work/settings.json`;
  envMocks(on, { [target]: `${SRC}/dot_claude-work/modify_settings.json.tmpl` });
  fsMocks(on, {
    [target]: JSON.stringify({
      permissions: {},
      other: { foo: 1 },
      _chezmoiManaged: JSON.stringify({ permissions: {} }),
    }),
  });

  const result = await $.tool.check({
    tool: 'Edit',
    input: { file_path: target, old_string: '{"foo":1}', new_string: '{"foo":2}' },
  });

  expect(result.decision).toBe('allow');
});

test('Edit of settings.json touching a key the live _chezmoiManaged ledger names (not the old hardcoded list) is denied', async ($, on) => {
  // Regression test for the drift bug: `env` was never in the old hardcoded
  // MANAGED_KEYS constant, so an Edit here used to go through unnoticed and
  // get silently reverted on the next chezmoi apply.
  const target = `${HOME}/.claude-work/settings.json`;
  envMocks(on, { [target]: `${SRC}/dot_claude-work/modify_settings.json.tmpl` });
  fsMocks(on, {
    [target]: JSON.stringify({
      env: { FOO: 'bar' },
      other: 1,
      _chezmoiManaged: JSON.stringify({ env: { FOO: 'bar' } }),
    }),
  });

  const result = await $.tool.check({
    tool: 'Edit',
    input: { file_path: target, old_string: '"env"', new_string: '"env2"' },
  });

  expect(result.decision).toBe('deny');
  expect(result.reason).toContain('env');
});

test('Edit of an unmanaged file is left alone', async ($, on) => {
  const target = `${HOME}/.claude/some-unmanaged-note.md`;
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Edit', input: { file_path: target, old_string: 'a', new_string: 'b' } });

  expect(result.decision).toBe('allow');
});

test('Write of a brand-new, not-yet-chezmoi-tracked file under skills/ is asked about', async ($, on) => {
  // Regression test: a new skill override written straight to the deployed
  // path instead of dot_claude/skills/ used to go through silently --
  // chezmoi managed has nothing to flag for a path with no source-tree
  // mapping yet.
  const target = `${HOME}/.claude-personal/skills/verify/SKILL.md`;
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('dot_claude/skills');
});

test('Write of a brand-new, not-yet-chezmoi-tracked file under rules/ is asked about', async ($, on) => {
  const target = `${HOME}/.claude/rules/some-new-rule.md`;
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('dot_claude/rules');
});

test('Bash: writing a brand-new, not-yet-chezmoi-tracked file under skills/ is asked about too', async ($, on) => {
  const target = `${HOME}/.claude-personal/skills/verify/SKILL.md`;
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cat <<EOF > ${target}\nnew skill\nEOF` },
  });

  expect(result.decision).toBe('ask');
});

test('an unmanaged file outside skills/ or rules/ is still left alone (no new noise)', async ($, on) => {
  // Not a regression test for existing behavior (that's covered by "Edit of
  // an unmanaged file is left alone" below) -- this one specifically guards
  // against widening the skills/rules check to the rest of .claude*/, where
  // settings.json, plugins/, projects/ and plans/ are legitimately
  // profile-local and never chezmoi-managed.
  const target = `${HOME}/.claude-personal/projects/some-project/memory/some-note.md`;
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: target } });

  expect(result.decision).toBe('allow');
});

test('a path outside any .claude*/dot_claude*/ tree is out of scope', async ($, on) => {
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: `${HOME}/projects/app/README.md` } });

  expect(result.decision).toBe('allow');
});

test('Bash: mv of a managed file is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `mv ${target} /tmp/out.md` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: an unrelated command is left alone', async ($, on) => {
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: 'git status' } });

  expect(result.decision).toBe('allow');
});

test('Bash: chezmoi add of a profile settings.json is denied', async ($, on) => {
  envMocks(on, {});
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `chezmoi add --force ${HOME}/.claude-personal/settings.json` },
  });

  expect(result.decision).toBe('deny');
  expect(result.reason).toContain('modify_');
});

test('Bash: a read-only chezmoi command near managed settings.json still denies (no key-filter in Bash)', async ($, on) => {
  const target = `${HOME}/.claude/settings.json`;
  envMocks(on, { [target]: `${SRC}/dot_claude/modify_settings.json.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `chezmoi status ${target}` },
  });

  // Not the add rule, but it IS a scanned candidate path into a managed
  // settings.json -- Bash has no old_string/new_string to key-filter
  // against, so every Bash candidate into a managed settings.json denies
  // outright, same as the bash hook this replaces (a known, documented
  // simplification there too: any Bash mutation shape near a managed
  // settings.json denies outright, read intent or not).
  expect(result.decision).toBe('deny');
  // The message must not claim this is a full overwrite -- Bash can't prove
  // that; it only knows it couldn't clear this candidate as a safe read.
  expect(result.reason).not.toContain('full overwrite');
  expect(result.reason).toContain("can't be proven read-only");
});

test('Bash: read-only execution of a managed script is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `bash ${target} authorize X auto` },
  });

  expect(result.decision).toBe('allow');
});

const MANAGED_SCRIPT = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
const OTHER_MANAGED = `${HOME}/.claude/rules/global-preferences.md`;

async function decideManagedScript($: any, on: any, command: string) {
  envMocks(on, { [MANAGED_SCRIPT]: `${SRC}/check-drift.sh`, [OTHER_MANAGED]: `${SRC}/global-preferences.md.tmpl` });
  fsMocks(on);
  return (await $.tool.check({ tool: 'Bash', input: { command } })).decision;
}

for (const [name, command] of [
  ['by path', `${MANAGED_SCRIPT} authorize chezmoi once`],
  ['with ~', '~/.claude/skills/setup-memory-workflow/scripts/check-drift.sh status-bloat'],
  ['quoted with $HOME', '"$HOME/.claude/skills/setup-memory-workflow/scripts/check-drift.sh" status-bloat'],
  ['after && and before a pipe', `cd /tmp && ${MANAGED_SCRIPT} status-bloat 2>&1 | tail -3`],
  ['on its own line', `cd /tmp\n${MANAGED_SCRIPT} status-bloat`],
  ['redirected to an unmanaged file', `${MANAGED_SCRIPT} status-bloat > /tmp/out`],
]) {
  test(`Bash: running a managed script directly is allowed (${name})`, async ($, on) => {
    expect(await decideManagedScript($, on, command)).toBe('allow');
  });
}

for (const [name, command] of [
  ['a redirect onto it', `> ${MANAGED_SCRIPT}`],
  ['a >| redirect onto it', `echo x >| ${MANAGED_SCRIPT}`],
  ['a continued line that writes to it', `cp /tmp/a \\\n${MANAGED_SCRIPT}`],
  ['an escaped separator before it', `cp /tmp/a\\; ${MANAGED_SCRIPT}`],
  ['a heredoc body feeding xargs rm', `xargs rm <<EOF\n${MANAGED_SCRIPT}\nEOF`],
  ['a multi-line array later removed', `files=(\n${MANAGED_SCRIPT}\n); rm "\${files[@]}"`],
  ['an assignment later removed', `f=${MANAGED_SCRIPT}; rm $f`],
  ['a run followed by a write to it', `${MANAGED_SCRIPT} && rm ${MANAGED_SCRIPT}`],
  ['a run whose argument is another managed file', `${MANAGED_SCRIPT} ${OTHER_MANAGED}`],
  ['a run redirected onto another managed file', `${MANAGED_SCRIPT} > ${OTHER_MANAGED}`],
]) {
  test(`Bash: a managed script path is still denied for ${name}`, async ($, on) => {
    expect(await decideManagedScript($, on, command)).toBe('deny');
  });
}

test('Bash: grep of a managed path is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `grep -n foo ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: ls of a managed path is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `ls ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: cat of a managed path is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `cat ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: a 2>&1 redirect does not get mistaken for the && boundary when scanning for a managed path', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `cat 2>&1 ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: a 0<&3 input redirect does not get mistaken for the && boundary when scanning for a managed path', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `cat 0<&3 ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: a closing double quote right after an escaped backslash still closes the string', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  // `\\` is one escaped backslash, not an escaped quote -- the `"` right
  // after it is a real, unescaped close. A naive "only look one char back"
  // rule would misjudge it as still escaped and swallow the rest of the
  // command as if it were inside a string.
  const result = await $.tool.check({ tool: 'Bash', input: { command: `echo "a\\\\" && cat ${target}` } });

  expect(result.decision).toBe('allow');
});

test('Bash: a cp onto a managed path after a backgrounded earlier command (lone &) is still denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  // Without treating a lone `&` as a segment boundary, the leading verb
  // lookup for the `cp` candidate below would read back to this backgrounded
  // `cat`'s own leading verb instead of `cp`'s -- misjudging a real write as
  // a safe read and letting it through.
  const result = await $.tool.check({ tool: 'Bash', input: { command: `cat /dev/null & cp /tmp/in.md ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: a heredoc only mentioning a managed path, consumed by cat, is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cat <<'EOF'\nSee ${target} for details\nEOF` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: a heredoc only mentioning a managed path, consumed by hc send, is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `hc send t32 <<'EOF'\nSee ${target}\nEOF` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: a python3 -c string that only contains a managed path as data is allowed', async ($, on) => {
  const target = `${HOME}/.claude/skills/setup-memory-workflow/scripts/check-drift.sh`;
  envMocks(on, { [target]: `${SRC}/dot_claude/skills/setup-memory-workflow/scripts/check-drift.sh` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `python3 -c "print('${target}')"` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: cp onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `cp /tmp/in.md ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: rm of a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `rm ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: ln onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `ln -sf /tmp/in.md ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: tee onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `echo x | tee ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: sed -i on a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `sed -i '' 's/a/b/' ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: echo > onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `echo x > ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: echo >> onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `echo x >> ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: chmod on a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `chmod 644 ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: touch on a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `touch ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: bash -c "echo x > managed" is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `bash -c "echo x > ${target}"` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: a heredoc fed to bash containing a cp onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `bash <<'EOF'\ncp /tmp/in.md ${target}\nEOF` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: an unrecognized verb near a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `some-unknown-tool ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: cat redirected onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `cat src.json > ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: grep appended onto a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: `grep x file >> ${target}` } });

  expect(result.decision).toBe('deny');
});

test('Bash: a heredoc redirected onto a managed path (redirect after <<) is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cat <<EOF > ${target}\nsome content\nEOF` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: sed -e script plus -i on a managed path is still denied (not misjudged as inline code)', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `sed -e 's/a/b/' -i ${target}` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: a managed path inside $(...) is denied regardless of the outer verb', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `echo $(cat ${target})` },
  });

  // Documents the fix: the outer verb is `echo` (already unsafe on its own),
  // but even `cat $(cat ${target})` -- outer verb allow-listed -- would deny,
  // because the candidate sits inside an unterminated $( ). This closes the
  // "safe outer verb credits an inner write" hole found while answering the
  // review's command-substitution question.
  expect(result.decision).toBe('deny');
});

test('Bash: a managed path inside backticks is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: 'echo `cat ' + target + '`' },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: find -execdir on a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `find ${target} -execdir rm {} \\;` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: find -fprintf on a managed path is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `find ${target} -fprintf /tmp/out.txt '%p\\n'` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: a managed path piped from find into xargs rm is allowed (accepted pipeline gap, not fixed)', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `find ${target} -maxdepth 1 | xargs rm` },
  });

  // Documents the accepted gap: the only literal candidate is in find's own
  // (safe) segment; xargs/rm's segment has no candidate text at all, since the
  // actual path flows through the pipe at runtime. Not a fix -- a record of
  // current, deliberate behavior.
  expect(result.decision).toBe('allow');
});

test('Bash: a heredoc piped into bash, containing a cp onto a managed path, is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cat <<EOF | bash\ncp x ${target}\nEOF` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: tee to /dev/null piped into sh, containing a cp onto a managed path, is denied', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `tee /dev/null <<EOF | sh\ncp x ${target}\nEOF` },
  });

  expect(result.decision).toBe('deny');
});

test('Bash: a heredoc piped into grep, only mentioning a managed path, is denied (accepted false positive)', async ($, on) => {
  const target = `${HOME}/.claude/rules/global-preferences.md`;
  envMocks(on, { [target]: `${SRC}/dot_claude/rules/global-preferences.md.tmpl` });
  fsMocks(on);

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cat <<EOF | grep foo\nSee ${target} for details\nEOF` },
  });

  // `grep` downstream of the pipe is itself a safe read verb, so this specific
  // case is actually harmless -- but the rule can't tell that without
  // recursively parsing the downstream command, which is out of scope for a
  // heuristic hook. This is an accepted false positive (an over-denial), not
  // something to special-case into an allow.
  expect(result.decision).toBe('deny');
});

const PACKAGES_YAML = `${SRC}/.chezmoidata/packages.yaml`;
const GLOBAL_PACKAGES = `
claude_code:
  plugins:
  - 'home-repo@chezmoi-personal'
  - 'ccenv-profile-guard@chezmoi-personal'
`;

test('Bash: installing a globally-declared plugin into one named profile is asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install home-repo@chezmoi-personal --scope user` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('personal');
  expect(result.reason).toContain('home-repo');
});

test('Bash: uninstalling a globally-declared plugin from one named profile is asked about too', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
});

test("Bash: installing with no profile named (the session's own ambient profile) is left alone", async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: 'claude plugin install home-repo@chezmoi-personal --scope user' },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: a for-loop over profiles is already cross-profile-aware and left alone', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `for profile in bedrock work; do CLAUDE_CONFIG_DIR=${HOME}/.claude-$profile claude plugin install home-repo@chezmoi-personal --scope user; done`,
    },
  });

  expect(result.decision).toBe('allow');
});

test("Bash: installing a plugin NOT in packages.yaml's global list into one profile is left alone", async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install project-only-plugin@some-marketplace` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: claude plugin details (read-only) on one named profile is left alone', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin details home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: a flag before the plugin name is still asked about (CLI options come before the plugin arg)', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install --scope user home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

const PACKAGES_YAML_WITH_DECOY = `
claude_code:
  skills:
  - 'not-a-plugin@some-marketplace'
  plugins:
  - 'home-repo@chezmoi-personal'
  - 'ccenv-profile-guard@chezmoi-personal'
`;

test('Bash: a plugin that only appears in a different, non-plugins @-shaped list is left alone', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: PACKAGES_YAML_WITH_DECOY });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install not-a-plugin@some-marketplace` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: a bare plugin name with no @marketplace suffix is still asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin uninstall home-repo` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

const PACKAGES_YAML_WITH_COMMENTED_ENTRY = `
claude_code:
  plugins:
  - 'home-repo@chezmoi-personal'
  # - 'example-skills@example-marketplace' # Project/local-only plugin
  - 'ccenv-profile-guard@chezmoi-personal'
`;

test('Bash: a commented-out plugin entry is not treated as globally declared', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: PACKAGES_YAML_WITH_COMMENTED_ENTRY });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install example-skills@example-marketplace` },
  });

  expect(result.decision).toBe('allow');
});

const PACKAGES_YAML_WITH_SIBLING_LIST_AFTER = `
claude_code:
  plugins:
  - 'home-repo@chezmoi-personal'
  skills:
  - 'not-a-plugin@some-marketplace'
`;

test('Bash: a sibling @-shaped list right after plugins: (not last in the file) is excluded, not swept into the block', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: PACKAGES_YAML_WITH_SIBLING_LIST_AFTER });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install not-a-plugin@some-marketplace` },
  });

  expect(result.decision).toBe('allow');
});

const PACKAGES_YAML_WITH_UNRELATED_PLUGINS_KEY = `
some_other_tool:
  plugins:
  - 'decoy@some-marketplace'
claude_code:
  plugins:
  - 'home-repo@chezmoi-personal'
`;

test("Bash: a plugins: key outside claude_code: (another tool's own config) is not mistaken for the global plugin list", async ($, on) => {
  // Regression test for the comment/code mismatch: declaredGlobalPlugins used
  // to take the first `plugins:` key anywhere in the file, which here belongs
  // to some_other_tool:, not claude_code:.
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: PACKAGES_YAML_WITH_UNRELATED_PLUGINS_KEY });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install decoy@some-marketplace` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: the real claude_code: global plugin is still asked about, even with an unrelated plugins: key earlier in the file', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: PACKAGES_YAML_WITH_UNRELATED_PLUGINS_KEY });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test('Bash: a plugin name wrapped in quotes is still asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall 'home-repo@chezmoi-personal'` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test('Bash: a plugin name butted directly against && with no space is still asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install home-repo@chezmoi-personal&& echo ok` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test('Bash: a later state-changing claude plugin call is checked even when an earlier one is read-only', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `claude plugin list; CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test('Bash: a plugin name mentioned later in an unrelated shell segment is not mistaken for the one actually installed', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install ccenv-profile-guard@chezmoi-personal && grep home-repo notes.md`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('ccenv-profile-guard');
  expect(result.reason).not.toContain('"home-repo"');
});

test("Bash: a .claude-plugin/ manifest path alongside a real CLAUDE_CONFIG_DIR doesn't read as a second named profile", async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo@chezmoi-personal && cat ${SRC}/plugins/home-repo/.claude-plugin/plugin.json`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test("Bash: a profile's own .claude-settings.json filename alongside a real CLAUDE_CONFIG_DIR doesn't read as a second named profile", async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo@chezmoi-personal && jq . ${SRC}/dot_claude-work/.claude-settings.json`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
});

test('Bash: a second claude plugin call naming a different profile later in the command does not suppress the check on an earlier one', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo && CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin list`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
  expect(result.reason).toContain('work');
});

test('Bash: an unrelated .claude-<name> path reference earlier in the command does not mask the real CLAUDE_CONFIG_DIR profile', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `cat ${HOME}/.claude-personal/settings.json && CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin uninstall home-repo@chezmoi-personal`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
  expect(result.reason).toContain('work');
});

test('Bash: a .claude-<name> path with no CLAUDE_CONFIG_DIR assignment (e.g. a cd) names no profile', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `cd ${HOME}/.claude-work && claude plugin install home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: chaining CLAUDE_CONFIG_DIR installs for every profile by hand is already cross-profile-aware and left alone', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-bedrock claude plugin install home-repo@chezmoi-personal && CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install home-repo@chezmoi-personal && CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin install home-repo@chezmoi-personal`,
    },
  });

  expect(result.decision).toBe('allow');
});

test('Bash: an unrelated plugin named under a different profile does not exempt the actually globally-declared one', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: {
      command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin install foo-unrelated@some-marketplace && CLAUDE_CONFIG_DIR=${HOME}/.claude-personal claude plugin install home-repo@chezmoi-personal`,
    },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
  expect(result.reason).toContain('personal');
});

test('Bash: a backslash line continuation between the CLAUDE_CONFIG_DIR assignment and the call is still asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work \\\nclaude plugin install home-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
  expect(result.reason).toContain('work');
});

test('Bash: a backslash line continuation between the verb and the plugin name is still asked about', async ($, on) => {
  envMocks(on, {});
  fsMocks(on, { [PACKAGES_YAML]: GLOBAL_PACKAGES });

  const result = await $.tool.check({
    tool: 'Bash',
    input: { command: `CLAUDE_CONFIG_DIR=${HOME}/.claude-work claude plugin install \\\nhome-repo@chezmoi-personal` },
  });

  expect(result.decision).toBe('ask');
  expect(result.reason).toContain('home-repo');
  expect(result.reason).toContain('work');
});

test('HOME unresolved (empty printenv output) fails safe to "ask", not a silent allow', async ($, on) => {
  // Every inScope regex is anchored on `home`; an empty/relative HOME would
  // otherwise make every path fall out of scope and silently allow instead
  // of asking.
  on('tool.check', () => ({ decision: 'allow' }));
  on('process.run', (_: unknown, e: { argv: readonly string[] }) => {
    const [cmd, ...rest] = e.argv;
    if (cmd === 'printenv' && rest[0] === 'HOME') return run('');
    throw new Error(`unexpected argv ${JSON.stringify(e.argv)}`);
  });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Write', input: { file_path: `${HOME}/.claude/settings.json` } });

  expect(result.decision).toBe('ask');
});

test('Bash: a plain non-plugin, non-managed-path command never spawns chezmoi source-path', async ($, on) => {
  on('tool.check', () => ({ decision: 'allow' }));
  let sourceRootCalls = 0;
  on('process.run', (_: unknown, e: { argv: readonly string[] }) => {
    const [cmd, ...rest] = e.argv;
    if (cmd === 'printenv' && rest[0] === 'HOME') return run(`${HOME}\n`);
    if (cmd === 'chezmoi' && rest[0] === 'source-path') {
      sourceRootCalls++;
      return run(`${SRC}\n`);
    }
    throw new Error(`unexpected argv ${JSON.stringify(e.argv)}`);
  });
  fsMocks(on);

  const result = await $.tool.check({ tool: 'Bash', input: { command: 'echo hello world' } });

  expect(result.decision).toBe('allow');
  expect(sourceRootCalls).toBe(0);
});
