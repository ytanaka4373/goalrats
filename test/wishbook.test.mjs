import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/index.mjs';
import { parseQuickList } from '../src/quick-list.mjs';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'wishbook-test-'));
  const file = join(dir, 'state.json');
  const server = createApp(file).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    await rm(dir, { recursive: true, force: true });
  });
  const call = async (path, method = 'GET', body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
    });
    return [response.status, await response.json()];
  };
  return { call, file };
}

test('Quick List keeps Unicode goals and removes pasted bullets, numbering and blank lines', () => {
  assert.deepEqual(parseQuickList(' • Fazer uma trilha\r\n\r\n2. 美術館へ行く\r\n- Bake bread\nWithout a bullet\n*'), [
    'Fazer uma trilha', '美術館へ行く', 'Bake bread', 'Without a bullet',
  ]);
  assert.deepEqual(parseQuickList(' \n \t\n • '), []);
});

test('Bulk creation is atomic, validates empty or invalid input, and persists UTF-8 goals', async (t) => {
  const { call, file } = await setup(t);
  const [, initial] = await call('/state');
  const details = { groupId: 'college', authorId: 'maya', year: 2026, category: 'Fun' };
  const [emptyCode] = await call('/goals', 'POST', { ...details, titles: [] });
  const [badCode] = await call('/goals', 'POST', { ...details, titles: ['Looks valid', ' '] });
  const [authorCode] = await call('/goals', 'POST', { ...details, authorId: 'hana', titles: ['Not a member'] });
  assert.equal(emptyCode, 400);
  assert.equal(badCode, 400);
  assert.equal(authorCode, 400);
  assert.equal((await call('/state'))[1].goals.length, initial.goals.length);

  const titles = parseQuickList('• Ver o pôr do sol\n• 美術館へ行く');
  const [code, result] = await call('/goals', 'POST', { ...details, titles });
  assert.equal(code, 200);
  assert.deepEqual(result.goals.slice(-2).map((goal) => [goal.title, goal.authorId, goal.status]), titles.map((title) => [title, 'maya', 'not_started']));
  const reloaded = createApp(file).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => reloaded.close((err) => err ? reject(err) : resolve())));
  await once(reloaded, 'listening');
  const fresh = await fetch(`http://127.0.0.1:${reloaded.address().port}/api/state`).then((response) => response.json());
  assert.deepEqual(fresh, result);
});

test('A goal status, memory, reaction, and edit persist; rollover copies once', async (t) => {
  const { call } = await setup(t);
  const [code, result] = await call('/goals/seed-2', 'PATCH', { status: 'rolled_over', yearEndNote: 'Ran ten miles together.' });
  assert.equal(code, 200);
  const original = result.goals.find((goal) => goal.id === 'seed-2');
  const copy = result.goals.find((goal) => goal.id === original.rolloverId);
  assert.equal(original.yearEndNote, 'Ran ten miles together.');
  assert.equal(copy.year, original.year + 1);
  assert.equal(copy.title, original.title);
  assert.equal(copy.status, 'not_started');
  assert.equal(copy.yearEndNote, undefined);
  const [, reacted] = await call('/goals/seed-2/reactions', 'POST', { emoji: '🎉' });
  assert.equal(reacted.goals.find((goal) => goal.id === 'seed-2').reactions['🎉'], original.reactions['🎉'] + 1);
  const [reactionError] = await call('/goals/seed-2/reactions', 'POST', { emoji: 'nope' });
  assert.equal(reactionError, 400);
  const [, updated] = await call('/goals/seed-2', 'PATCH', { status: 'achieved', title: 'Run a half marathon', notes: '', category: 'Health' });
  assert.equal(updated.goals.find((goal) => goal.id === 'seed-2').title, 'Run a half marathon');
  const [, rolled] = await call('/goals/seed-2', 'PATCH', { status: 'rolled_over' });
  assert.equal(rolled.goals.length, result.goals.length);
  const [, deleted] = await call('/goals/seed-2', 'DELETE');
  assert.equal(deleted.goals.some((goal) => goal.id === 'seed-2'), false);
  assert.equal((await call('/goals/seed-2', 'PATCH', { status: 'achieved' }))[0], 404);
});

test('Friend groups can start with one member and add new or existing friends', async (t) => {
  const { call } = await setup(t);
  const [invalid] = await call('/groups', 'POST', { memberId: 'yuki', name: '' });
  assert.equal(invalid, 400);
  const [status, result] = await call('/groups', 'POST', { memberId: 'yuki', name: 'Coffee Friends', emoji: '☕' });
  assert.equal(status, 200);
  const group = result.groups.at(-1);
  assert.deepEqual(group.memberIds, ['yuki']);
  const path = `/groups/${group.id}/members`;
  assert.equal((await call(path, 'POST', { memberId: 'yuki' }))[0], 400);
  const [, joined] = await call(path, 'POST', { memberId: 'maya' });
  assert.deepEqual(joined.groups.at(-1).memberIds, ['yuki', 'maya']);
  const [, added] = await call(path, 'POST', { name: 'André Silva' });
  assert.equal(added.members.at(-1).initials, 'AS');
  assert.deepEqual(added.groups.at(-1).memberIds, ['yuki', 'maya', added.members.at(-1).id]);
  assert.equal((await call(`/groups/missing/members`, 'POST', { name: 'Jim' }))[0], 404);
});
