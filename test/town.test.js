import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { createRunner } from '../server/runner.js';
import { helperAccess, introduce } from '../server/town.js';

process.env.PATH = `${path.join(import.meta.dirname, 'bin')}${path.delimiter}${process.env.PATH}`;

const agent = (name, rest) => ({ name, does: `${name} things.`, systemPrompt: `You are ${name}.`, access: 'full', ...rest });
const agents = [agent('Ann'), agent('Bob', { access: 'read' }), agent('Cat'), agent('Dan')];

let runner;
beforeEach(() => {
  runner?.stopAll();
  runner = createRunner(() => {}, { loadAgents: async () => agents, townUrl: () => 'http://localhost/mcp' });
});

async function until(check) {
  for (let i = 0; i < 500; i++) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('It never happened.');
}
const latest = (name) => runner.list().findLast((run) => run.agent === name);
const facts = async (name) => JSON.parse((await until(() => latest(name)?.steps[0])).text);
const give = async (name, access = 'full') => {
  const run = runner.start(agents, { agent: name, task: 'wait', folder: tmpdir(), access });
  return { run, ...(await facts(name)) };
};
const ask = (token, name, request = 'help') => runner.ask(token, { name, request });

test('a neighbour answers, and both runs show it', async () => {
  const ann = await give('Ann');
  const answer = await ask(ann.token, 'bob');
  assert.match(answer, /Your neighbour Ann asks for your help.*help/s);
  assert.deepEqual(ann.run.asks.map((a) => [a.to, a.request, a.status, a.reply]), [['Bob', 'help', 'done', answer]]);
  assert.equal(latest('Bob').parentId, ann.run.id);
  assert.deepEqual(latest('Bob').chain, ['Ann', 'Bob']);
  assert.equal(ann.run.status, 'running');
});

test('agents hear about the others, but not about themselves', async () => {
  const { prompt } = await give('Ann');
  assert.match(prompt, /- Bob: Bob things\./);
  assert.doesNotMatch(prompt, /- Ann/);
});

test('a chain stops at two helpers, and cannot loop', async () => {
  const ann = await give('Ann');
  ask(ann.token, 'Cat', 'wait').catch(() => {});
  const cat = await facts('Cat');
  await assert.rejects(ask(cat.token, 'Ann'), /already part of this task/);
  ask(cat.token, 'Dan', 'wait').catch(() => {});
  const dan = await facts('Dan');
  assert.equal(dan.token, undefined);
  assert.doesNotMatch(dan.prompt, /neighbours/);
});

test('a task has five requests, shared by everyone on it', async () => {
  const ann = await give('Ann');
  for (let i = 0; i < 4; i++) await ask(ann.token, 'Bob');
  const viaCat = ask(ann.token, 'Cat', 'wait').catch(() => {});
  const cat = await facts('Cat');
  await assert.rejects(ask(cat.token, 'Dan'), /used all 5/);
  runner.stop(latest('Cat').id);
  await viaCat;
  await assert.rejects(ask(ann.token, 'Bob'), /used all 5/);
});

test('busy, unknown and second neighbours are refused', async () => {
  const ann = await give('Ann');
  const dan = await give('Dan');
  await assert.rejects(ask(ann.token, 'Dan'), /Dan is busy/);
  await assert.rejects(ask(ann.token, 'Zoe'), /You can ask: Bob, Cat, Dan/);
  ask(ann.token, 'Bob', 'wait').catch(() => {});
  await until(() => latest('Bob'));
  await assert.rejects(ask(ann.token, 'Cat'), /one at a time/);
  await assert.rejects(ask(dan.token, 'Bob'), /Bob is busy/);
  await assert.rejects(ask('made-up', 'Bob'), /run has ended/);
});

test('stopping an agent stops everyone helping it', async () => {
  const ann = await give('Ann');
  ask(ann.token, 'Cat', 'wait').catch(() => {});
  const cat = await facts('Cat');
  ask(cat.token, 'Dan', 'wait').catch(() => {});
  await facts('Dan');
  runner.stop(ann.run.id);
  assert.deepEqual(['Ann', 'Cat', 'Dan'].map((name) => latest(name).status), ['stopped', 'stopped', 'stopped']);
  assert.equal(runner.knows(ann.token), false);
});

test('an asker hears when its helper is stopped or fails', async () => {
  const ann = await give('Ann');
  const stopped = assert.rejects(ask(ann.token, 'Bob', 'wait'), /The user stopped Bob/);
  await facts('Bob');
  runner.stop(latest('Bob').id);
  await stopped;
  await assert.rejects(ask(ann.token, 'Cat', 'crash'), /Cat could not finish/);
  assert.equal(ann.run.status, 'running');
});

test('a helper is stopped when its asker stops waiting', async () => {
  const ann = await give('Ann');
  const gone = new AbortController();
  const asked = assert.rejects(runner.ask(ann.token, { name: 'Bob', request: 'wait' }, gone.signal));
  await facts('Bob');
  gone.abort();
  await asked;
  assert.equal(latest('Bob').status, 'stopped');
});

test('a helper never gets more access than the asker', async () => {
  const access = (helper, asker, given) => helperAccess(agent('H', helper), agent('A', asker), { access: given });
  assert.equal(access({ access: 'full' }, {}, 'full'), 'full');
  assert.equal(access({ access: 'full' }, {}, 'edit'), 'edit');
  assert.equal(access({ access: 'read' }, {}, 'full'), 'read');
  assert.equal(access({ access: undefined }, {}, 'full'), 'read');
  assert.equal(access({ access: 'full' }, { disallowedTools: ['Edit'] }, 'full'), 'read');
  assert.equal(access({ access: 'full' }, { tools: ['Read'] }, 'full'), 'read');

  const ann = await give('Ann', 'edit');
  ask(ann.token, 'Cat', 'wait').catch(() => {});
  assert.equal((await facts('Cat')).mode, 'acceptEdits');
});

test('only the latest runs are kept', async () => {
  const ann = await give('Ann');
  for (let i = 0; i < 5; i++) await ask(ann.token, 'Bob');
  runner.stop(ann.run.id);
  const again = await give('Ann');
  for (let i = 0; i < 5; i++) await ask(again.token, 'Bob');
  await ask((await give('Dan')).token, 'Bob');
  assert.equal(runner.list().filter((run) => run.agent === 'Bob').length, 10);
});

test('an agent living alone is told about nobody', () => {
  assert.equal(introduce(['Ann'], [agent('Ann')]), '');
});

test.after(() => runner.stopAll());
