import { parseHcList } from '../../../domain/hc';
import type { RunOut, StartSpec, Started, Transport } from './transport';

// The herdr-core transport: repo agents are `hc run --bg` children of this
// terminal, messaged with `hc send` and stopped with `hc kill`. hc kills a
// `die_with_parent` child (the default; nothing here passes
// `--outlive-parent`) itself when this terminal exits, so there's no
// separate kill-on-exit argv to build here.

export const hcTransport: Transport = {
  id: 'hc',
  channel: 'hc send/hc wait',
  listArgv: ['hc', 'ls', '--json'],
  parseList: parseHcList,
  startArgv: (s: StartSpec) => [
    'hc',
    'run',
    '--bg',
    '--json',
    '--rm',
    '--name',
    s.name,
    '--cwd',
    s.cwd,
    ...Object.entries(s.labels ?? {}).flatMap(([k, v]) => ['--label', `${k}=${v}`]),
    '--',
    ...s.argv,
  ],
  parseStart(r: RunOut): Started {
    // stdout only carries the JSON; hc's errors and warnings go to stderr.
    if (r.exitCode === 0) {
      try {
        const address = (JSON.parse(r.stdout) as { address?: string }).address;
        if (address) return { address };
      } catch {
        // reported below
      }
    }
    const why = `${r.stderr} ${r.stdout}`.trim();
    return { error: `hc run failed${why ? `: ${why}` : ''}` };
  },
  sendArgv: (to: string, text: string) => ['hc', 'send', to, text],
  killArgv: (address: string) => ['hc', 'kill', address],
  // A `--rm` terminal is removed as it dies, so hc then answers not_found
  // ("t7 was removed", exit 3): that is a success too.
  parseKill: (r: RunOut) => r.exitCode === 0 || /"kind":"not_found"/.test(`${r.stdout}${r.stderr}`),
};
