import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';

const run = (command, args, options) =>
  new Promise((resolve) => {
    const child = execFile(command, args, { timeout: 10_000, maxBuffer: 5_000_000, ...options }, (error, stdout) => resolve({ error, stdout }));
    child.stdin?.end();
  });

/** Whether agents can run: 'ready', 'missing' or 'signed-out'. Uses no tokens. */
export async function checkClaude(env) {
  const { error, stdout } = await run('claude', ['auth', 'status'], { env });
  if (error?.code === 'ENOENT') return 'missing';
  try {
    return JSON.parse(stdout).loggedIn === false ? 'signed-out' : 'ready';
  } catch {
    return 'ready'; // It could not tell, and a run will say what is wrong.
  }
}

const MARK = '__agent_hood__';
const OWN = new Set(['_', 'PWD', 'OLDPWD', 'SHLVL']);
const USUAL_PLACES = [path.join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];

/**
 * An app opened from the Dock does not get the settings of the user's shell, so
 * it would not find `claude`, or the tools agents use. This fetches them.
 */
export async function useShellEnv() {
  const { stdout } = await run(process.env.SHELL || '/bin/zsh', ['-ilc', `printf ${MARK}; /usr/bin/env -0; printf ${MARK}`], { timeout: 5000 });
  for (const entry of stdout?.split(MARK)[1]?.split('\0') ?? []) {
    const at = entry.indexOf('=');
    const key = entry.slice(0, at);
    if (at > 0 && !OWN.has(key) && (key === 'PATH' || !(key in process.env))) process.env[key] = entry.slice(at + 1);
  }
  const places = (process.env.PATH ?? '').split(path.delimiter);
  process.env.PATH = [...places, ...USUAL_PLACES.filter((place) => !places.includes(place))].join(path.delimiter);
}
