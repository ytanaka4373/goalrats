import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/index.mjs';
import { seed } from '../server/seed.mjs';
import { activeStreak, rankMembers } from '../src/activity-stats.mjs';
import { parseQuickList, quickListEntries } from '../src/quick-list.mjs';

async function setup(t, existing) {
  const dir = await mkdtemp(join(tmpdir(), 'wishbook-test-'));
  const file = join(dir, 'state.json');
  if (existing) await writeFile(file, JSON.stringify(existing));
  const server = createApp(file).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    await rm(dir, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, method = 'GET', body) => {
    const response = await fetch(`${url}/api${path}`, {
      method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
    });
    return [response.status, await response.json()];
  };
  return { call, file, url };
}

test('Quick List keeps Unicode goals and removes pasted bullets, numbering and blank lines', () => {
  assert.deepEqual(parseQuickList(' • Fazer uma trilha\r\n\r\n2. 美術館へ行く\r\n- Bake bread\nWithout a bullet\n*'), [
    'Fazer uma trilha', '美術館へ行く', 'Bake bread', 'Without a bullet',
  ]);
  assert.deepEqual(parseQuickList(' \n \t\n • '), []);
  assert.deepEqual(quickListEntries('3.Run a 5K\n\n4)Try 3.5 miles\n3.5 miles'), [
    { line: 1, title: 'Run a 5K' }, { line: 3, title: 'Try 3.5 miles' }, { line: 4, title: '3.5 miles' },
  ]);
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
  const [, updated] = await call('/goals/seed-2', 'PATCH', { status: 'achieved', title: 'Run a half marathon', notes: '', category: 'Health', undoRollover: 'keep' });
  assert.equal(updated.goals.find((goal) => goal.id === 'seed-2').title, 'Run a half marathon');
  const [, rolled] = await call('/goals/seed-2', 'PATCH', { status: 'rolled_over' });
  assert.equal(rolled.goals.length, result.goals.length);
  const [, deleted] = await call('/goals/seed-2', 'DELETE');
  assert.equal(deleted.goals.some((goal) => goal.id === 'seed-2'), false);
  assert.equal((await call('/goals/seed-2', 'PATCH', { status: 'achieved' }))[0], 404);
});

test('Undoing a rollover requires a choice, and removal allows a fresh rollover without duplicates', async (t) => {
  const { call } = await setup(t);
  const path = '/goals/seed-2';
  const [, first] = await call(path, 'PATCH', { status: 'rolled_over' });
  const copyId = first.goals.find((goal) => goal.id === 'seed-2').rolloverId;
  assert.equal((await call(path, 'PATCH', { status: 'not_started' }))[0], 409);
  assert.equal((await call('/state'))[1].goals.length, first.goals.length);
  const [, undone] = await call(path, 'PATCH', { status: 'not_started', undoRollover: 'remove' });
  assert.equal(undone.goals.find((goal) => goal.id === 'seed-2').status, 'not_started');
  assert.equal(undone.goals.find((goal) => goal.id === 'seed-2').rolloverId, undefined);
  assert.equal(undone.goals.some((goal) => goal.id === copyId), false);
  const [, rolled] = await call(path, 'PATCH', { status: 'rolled_over' });
  const newId = rolled.goals.find((goal) => goal.id === 'seed-2').rolloverId;
  assert.notEqual(newId, copyId);
  assert.equal(rolled.goals.find((goal) => goal.id === newId).year, 2027);
  await call(`/goals/${newId}`, 'DELETE');
  assert.equal((await call(path, 'PATCH', { status: 'not_started' }))[0], 200);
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

test('Group management validates renames and removes only goals belonging to the removed member or deleted group', async (t) => {
  const { call } = await setup(t);
  const [, initial] = await call('/state');
  assert.equal((await call('/groups/college', 'PATCH', { name: ' ' }))[0], 400);
  assert.equal((await call('/groups/missing', 'PATCH', { name: 'New' }))[0], 404);
  const [renamedStatus, renamed] = await call('/groups/college', 'PATCH', { name: ' Classmates ' });
  assert.equal(renamedStatus, 200);
  assert.equal(renamed.groups.find((group) => group.id === 'college').name, 'Classmates');
  const [removedStatus, removed] = await call('/groups/college/members/yuki', 'DELETE');
  assert.equal(removedStatus, 200);
  assert.equal(removed.groups.find((group) => group.id === 'college').memberIds.includes('yuki'), false);
  assert.deepEqual(removed.members, initial.members);
  assert.deepEqual(removed.goals, initial.goals.filter((goal) => goal.groupId !== 'college' || goal.authorId !== 'yuki'));
  assert.equal((await call('/groups/college/members/yuki', 'DELETE'))[0], 404);
  const [deletedStatus, deleted] = await call('/groups/college', 'DELETE');
  assert.equal(deletedStatus, 200);
  assert.equal(deleted.groups.some((group) => group.id === 'college'), false);
  assert.deepEqual(deleted.goals, initial.goals.filter((goal) => goal.groupId !== 'college'));
  assert.equal((await call('/groups/college', 'DELETE'))[0], 404);
  const [, created] = await call('/groups', 'POST', { name: 'Solo', memberId: 'yuki' });
  assert.equal((await call(`/groups/${created.groups.at(-1).id}/members/yuki`, 'DELETE'))[0], 400);
});

test('Legacy notebooks gain example check-ins without replacing their existing goals', async (t) => {
  const { checkins: _checkins, ...legacy } = seed();
  legacy.goals = legacy.goals.slice(1);
  const { call, file } = await setup(t, legacy);
  const [, updated] = await call('/state');
  assert.deepEqual(updated.goals, legacy.goals);
  assert.equal(updated.checkins.some((item) => item.goalId === 'seed-1'), false);
  assert.deepEqual(new Set(updated.checkins.map((item) => item.groupId)), new Set(['college', 'runners', 'tokyo']));
  assert.ok(updated.checkins.some((item) => item.comments.length && item.reactions['❤️'] > 0));
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).checkins, updated.checkins);
});

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH1sAAAAASUVORK5CYII=';

test('Check-ins persist with optional photos and goal links; cheers, comments, and author-controlled deletion update the feed', async (t) => {
  const { call, url, file } = await setup(t);
  const [, initial] = await call('/state');
  const input = { groupId: 'runners', authorId: 'yuki', goalId: 'seed-2', title: ' Sunrise 5K ', notes: ' Corri com amigos. ' };
  assert.equal((await call('/checkins', 'POST', { ...input, title: ' ' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, groupId: 'college' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, goalId: 'seed-13' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, authorId: 'maya' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, photo: 'data:image/png;base64,SGVsbG8=' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, photo: 'data:image/svg+xml;base64,' + png }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, photo: 'data:image/png;base64,' + png + 'A'.repeat(7 * 1024 * 1024) }))[0], 413);
  assert.equal((await call('/state'))[1].checkins.length, initial.checkins.length);
  const [status, posted] = await call('/checkins', 'POST', { ...input, photo: 'data:image/png;base64,' + png });
  assert.equal(status, 200);
  const item = posted.checkins.at(-1);
  assert.equal(item.title, 'Sunrise 5K');
  assert.equal(item.notes, 'Corri com amigos.');
  assert.equal(item.goalId, 'seed-2');
  assert.equal(item.photo, undefined);
  assert.match(item.photoUrl, /^\/uploads\/[a-f\d-]+\.png$/);
  assert.deepEqual(item.comments, []);
  const image = await fetch(url + item.photoUrl);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(png, 'base64'));

  const path = `/checkins/${item.id}`;
  assert.equal((await call(path + '/comments', 'POST', { authorId: 'kenji', text: '' }))[0], 400);
  assert.equal((await call(path + '/comments', 'POST', { authorId: 'maya', text: 'Great work!' }))[0], 403);
  assert.equal((await call(path + '/reactions', 'POST', { authorId: 'kenji', emoji: 'nope' }))[0], 400);
  const [, commented] = await call(path + '/comments', 'POST', { authorId: 'kenji', text: ' Nice run! ' });
  assert.deepEqual(commented.checkins.at(-1).comments.map(({ text, authorId }) => [text, authorId]), [['Nice run!', 'kenji']]);
  const [, cheered] = await call(path + '/reactions', 'POST', { authorId: 'sofia', emoji: '🎉' });
  assert.equal(cheered.checkins.at(-1).reactions['🎉'], 1);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).checkins, cheered.checkins);
  assert.equal((await call(path, 'DELETE', { authorId: 'sofia' }))[0], 403);
  const [deletedStatus, deleted] = await call(path, 'DELETE', { authorId: 'yuki' });
  assert.equal(deletedStatus, 200);
  assert.equal(deleted.checkins.some((checkin) => checkin.id === item.id), false);
  assert.equal((await fetch(url + item.photoUrl)).status, 404);
  assert.equal((await call(path, 'DELETE', { authorId: 'yuki' }))[0], 404);

  const [generalStatus, general] = await call('/checkins', 'POST', { ...input, goalId: '', notes: undefined });
  assert.equal(generalStatus, 200);
  assert.equal(general.checkins.at(-1).goalId, undefined);
  assert.equal(general.checkins.at(-1).photoUrl, undefined);
  assert.equal(general.checkins.at(-1).notes, '');
});

test('Removing a group or member clears their group check-ins, comments and photos only', async (t) => {
  const { call, url } = await setup(t);
  const [, posted] = await call('/checkins', 'POST', { authorId: 'yuki', groupId: 'college', title: 'A photo', photo: 'data:image/png;base64,' + png });
  const item = posted.checkins.at(-1);
  const [, removed] = await call('/groups/college/members/yuki', 'DELETE');
  assert.equal(removed.checkins.some((checkin) => checkin.groupId === 'college' && (checkin.authorId === 'yuki' || checkin.comments.some((c) => c.authorId === 'yuki'))), false);
  assert.equal((await fetch(url + item.photoUrl)).status, 404);
  const [, deleted] = await call('/groups/college', 'DELETE');
  assert.deepEqual(deleted.checkins, posted.checkins.filter((checkin) => checkin.groupId !== 'college'));
});

test('Streaks count distinct UTC days through today or yesterday; leaderboard ranks by points then streak', () => {
  const entry = (day, authorId = 'a') => ({ authorId, createdAt: `2027-01-0${day}T13:00:00.000Z` });
  const now = Date.parse('2027-01-05T02:00:00.000Z');
  assert.equal(activeStreak([], now), 0);
  assert.equal(activeStreak([entry(3)], now), 0);
  assert.equal(activeStreak([entry(4), entry(4), entry(3)], now), 2);
  assert.equal(activeStreak([entry(5), entry(4), entry(2)], now), 2);
  const members = [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }, { id: 'c', name: 'Cam' }];
  const scores = rankMembers(members, [entry(5), entry(5), entry(4, 'b'), entry(3, 'b')], [{ authorId: 'c', status: 'achieved' }], now);
  assert.deepEqual(scores.map(({ member, checkins, streak, achieved, score }) => [member.id, checkins, streak, achieved, score]), [
    ['c', 0, 0, 1, 25], ['b', 2, 2, 0, 20], ['a', 2, 1, 0, 20],
  ]);
});
