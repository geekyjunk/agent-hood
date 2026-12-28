import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Some skills can only be started by a person typing them, so an agent cannot load them. */
function isUserOnly(name, cwd) {
  return [cwd, homedir()].some((base) => {
    const file = path.join(base, '.claude/skills', name, 'SKILL.md');
    if (name.includes(':') || !existsSync(file)) return false;
    const [, frontmatter = ''] = readFileSync(file, 'utf8').split(/^---\s*$/m);
    return /^disable-model-invocation:\s*true\s*$/m.test(frontmatter);
  });
}

/** Asks Claude Code which skills and models this computer has. Uses no tokens. */
export function readOptions(cwd, env) {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--print', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const done = (options) => {
      clearTimeout(timer);
      child.kill();
      resolve(options);
    };
    const timer = setTimeout(() => done({ skills: [], models: [] }), 10_000);
    let buffer = '';
    child.on('error', () => done({ skills: [], models: [] }));
    child.on('close', () => done({ skills: [], models: [] }));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message.type !== 'control_response') continue;
        const { commands = [], models = [] } = message.response?.response ?? {};
        done({
          skills: commands.filter((c) => !c.builtin && !isUserOnly(c.name, cwd)).map((c) => ({ name: c.name, description: c.description ?? '' })),
          models: models.filter((m) => m.value !== 'default').map((m) => ({ value: m.value, label: m.displayName })),
        });
      }
    });
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'options', request: { subtype: 'initialize' } })}\n`);
  });
}
