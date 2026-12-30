import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { checkClaude } from '../server/claude.js';
import { serve } from '../server/serve.js';

process.env.PATH = `${path.join(import.meta.dirname, 'bin')}${path.delimiter}${process.env.PATH}`;

const ann = { name: 'Ann', systemPrompt: 'You are Ann.', access: 'full' };
let dir;
let hood;
const open = async (options) => {
  hood = await serve({
    ports: [0],
    agentsFile: path.join(dir, 'agents.json'),
    dataDir: dir,
    loadHandwritten: async () => [{ name: 'Bob', systemPrompt: 'You are Bob.' }],
    ...options,
  });
};
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'agent-hood-'));
  await open();
});
afterEach(async () => {
  await hood.close();
  await rm(dir, { recursive: true });
});

const get = async (name) => (await fetch(`${hood.url}/api/${name}`)).json();
const post = async (name, body, headers = {}) => {
  const res = await fetch(`${hood.url}/api/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: hood.url, ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
};
const run = (agent, task = 'wait') => post('run', { agent, task, folder: tmpdir(), access: 'full' });

/** Reads the event stream until `check` is happy, and gives back every message. */
async function follow(check, meanwhile) {
  const stop = new AbortController();
  const res = await fetch(`${hood.url}/api/events`, { signal: stop.signal });
  const messages = [];
  let text = '';
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    const parts = text.split('\n\n');
    text = parts.pop();
    for (const part of parts) messages.push(JSON.parse(part.replace(/^data: /, '')));
    if (messages.length && meanwhile) {
      meanwhile();
      meanwhile = null;
    }
    if (check(messages)) break;
  }
  stop.abort();
  return messages;
}

test('a new agent lives here at once, and can be changed and removed', async () => {
  assert.deepEqual((await get('agents')).map((a) => a.name), ['Bob']);
  await post('save', { agent: ann });
  assert.deepEqual((await get('agents')).map((a) => [a.name, a.created]), [['Bob', undefined], ['Ann', true]]);
  await post('save', { agent: { ...ann, name: 'Anna' }, original: 'Ann' });
  assert.equal((await get('agents'))[1].name, 'Anna');
  assert.equal((await post('save', { agent: { ...ann, name: 'bob' } })).status, 400);
  await post('remove', { name: 'Anna' });
  assert.equal((await get('agents')).length, 1);
});

test('the page gets each step once', async () => {
  const done = (messages) => messages.at(-1).change?.status === 'done';
  const messages = await follow(done, () => run('Bob', 'hello'));
  const changes = messages.slice(1).map((m) => m.change);
  assert.equal(changes.flatMap((c) => c.steps).length, 1);
  const [{ runs }] = await follow((m) => m.length);
  assert.equal(runs[0].steps.length, 1);
  assert.match(runs[0].result, /Answer to: hello/);
});

test('runs are still there next time, and one that was cut off is stopped', async () => {
  await follow((m) => m.at(-1).change?.status === 'done', () => run('Bob', 'hello'));
  await run('Bob');
  await follow((m) => m[0].runs[1]?.steps.length || m.at(-1).change?.steps.length);
  await hood.close();
  assert.deepEqual(hood.working(), []);
  await open();
  const [{ runs }] = await follow((m) => m.length);
  assert.deepEqual(runs.map((r) => [r.status, r.past]), [['done', true], ['stopped', true]]);
  assert.match(runs[1].result, /Agent Hood was closed/);
});

test('a crash does not leave a run working for ever', async () => {
  await run('Bob');
  const file = path.join(dir, 'runs.json');
  for (let i = 0; i < 100 && !(await readFile(file, 'utf8').catch(() => '')).includes('running'); i++) await new Promise((r) => setTimeout(r, 20));
  const crashed = await readFile(file, 'utf8');
  await hood.close();
  await writeFile(file, crashed);
  await open();
  const [{ runs }] = await follow((m) => m.length);
  assert.deepEqual([runs[0].status, runs[0].endedAt], ['stopped', null]);
  assert.equal((await run('Bob')).status, 'running');
});

test('only so many agents work at once', async () => {
  await post('save', { agent: ann });
  await hood.setLimit(1);
  await run('Bob');
  const refused = await run('Ann');
  assert.match(refused.error, /most allowed at once/);
  await hood.close();
  await open();
  assert.equal(hood.limit(), 1);
});

test('other websites, and pages without the key, are turned away', async () => {
  assert.equal((await post('run', {}, { origin: 'https://example.com' })).status, 403);
  await hood.close();
  await open({ key: 'secret' });
  assert.equal((await fetch(`${hood.url}/api/agents`)).status, 403);
  assert.equal((await fetch(`${hood.url}/api/agents`, { headers: { 'x-agent-hood-key': 'secret' } })).status, 200);
});

test('only the built page is served', async () => {
  for (const file of ['/../package.json', '/%2e%2e/package.json', '/..%2f..%2fagents.js', '/created-agents.json']) {
    assert.equal((await fetch(hood.url + file)).status, 404, file);
  }
});

test('it notices when Claude Code is missing', async () => {
  assert.equal(await checkClaude({ PATH: dir }), 'missing');
});
