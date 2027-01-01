import assert from 'node:assert/strict';
import { createHmac, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { initializeAuth } from '../server/auth.mjs';
import { createApp } from '../server/index.mjs';
import { metricsSnapshot } from '../server/metrics.mjs';
import { localStorage } from '../server/storage.mjs';

const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';

async function setup(t, options = {}, prepare) {
  const vars = { NODE_ENV: 'production', ALLOW_PREVIEW_AUTH: '', APP_BASE_URL: '', TRUST_PROXY_HOPS: '', SESSION_SECRET: '',
    RESEND_API_KEY: '', EMAIL_FROM: '', ADMIN_EMAILS: '', ADMIN_MEMBER_IDS: '', ...options };
  const old = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  const dir = await mkdtemp(join(tmpdir(), 'goalrats-security-'));
  const file = join(dir, 'wishbook.json');
  if (prepare) prepare(localStorage(file));
  const server = createApp(file).listen(0, '127.0.0.1');
  t.after(async () => {
    for (const key of Object.keys(vars)) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
    await new Promise((done) => server.close(done));
    await rm(dir, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return Object.assign((path, method = 'GET', body, headers) => fetch(base + path, { method, headers: {
    ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'manual' }), { dir });
}

const cookie = (response, name = 'goalrats_session') => response.headers.getSetCookie().find((item) => item.startsWith(name + '='))?.split(';')[0];

test('Public responses set security headers; only trusted HTTPS enables HSTS', async (t) => {
  const send = await setup(t);
  const http = await send('/api/auth/me', 'GET', undefined, { 'X-Forwarded-Proto': 'https' });
  assert.equal(http.status, 200);
  assert.equal(http.headers.get('Strict-Transport-Security'), null);
  assert.equal(http.headers.get('X-Powered-By'), null);
  assert.equal(http.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(http.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(http.headers.get('X-Frame-Options'), 'DENY');
  assert.match(http.headers.get('Content-Security-Policy'), /script-src 'self';.*frame-ancestors 'none'/);
  assert.match(http.headers.get('Permissions-Policy'), /camera=\(\)/);
  process.env.APP_BASE_URL = 'https://goals.example.test';
  const https = await send('/api/auth/me');
  assert.equal(https.headers.get('Strict-Transport-Security'), 'max-age=31536000');
  assert.equal(https.headers.get('Cache-Control'), 'no-store');
});

test('Public mode turns off preview auth and legacy access', async (t) => {
  const send = await setup(t, { ALLOW_PREVIEW_AUTH: 'true', APP_BASE_URL: 'https://goals.example.test' });
  const details = { name: 'Demo Friend', email: 'demo@example.test', password: 'demo-password-123' };
  const signed = await send('/api/auth/email/signup', 'POST', details);
  assert.equal(signed.status, 200);
  assert.match(signed.headers.get('Content-Security-Policy'), /frame-ancestors 'self' https:\/\/app.devin.ai/);
  process.env.ALLOW_PREVIEW_AUTH = '';
  const headers = { 'X-Wishbook-Member': 'yuki' };
  const me = await (await send('/api/auth/me', 'GET', undefined, headers)).json();
  assert.equal(me.previewAllowed, false);
  assert.equal(me.user, null);
  assert.equal(me.emailDelivery, 'password');
  const state = await (await send('/api/state?as=yuki', 'GET', undefined, headers)).json();
  assert.ok(state.groups.length > 0);
  assert.ok(state.groups.every((group) => group.visibility === 'public'));
  assert.ok(state.goals.every((goal) => state.groups.some((group) => group.id === goal.groupId)));
  assert.equal((await send('/api/groups', 'POST', { name: 'New Group', memberId: 'yuki' }, headers)).status, 401);
});

test('Cross-origin writes are denied before handling JSON or acting as a member', async (t) => {
  const send = await setup(t, { ALLOW_PREVIEW_AUTH: 'true', APP_BASE_URL: 'https://goals.example.test' });
  const path = '/api/groups';
  const body = { name: 'Friends' };
  assert.equal((await send(path, 'POST', body, { Origin: 'https://other.example.test' })).status, 403);
  assert.equal((await send(path, 'POST', body, { 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await send(path, 'POST', body, { Origin: 'https://goals.example.test', 'Sec-Fetch-Site': 'cross-site' })).status, 200);
});

test('Metrics require an allowlisted account, even if a non-admin claims the preview actor', async (t) => {
  const password = 'strong-password-123';
  const send = await setup(t, { ADMIN_EMAILS: ' Staff@Example.test , ', ADMIN_MEMBER_IDS: 'account-approved' }, (storage) => {
    const auth = initializeAuth();
    const key = createHmac('sha256', auth.secret).update('email-account:direct::yuki.tnak@gmail.com').digest('base64url');
    const salt = 'test-salt';
    auth.passwords[key] = { salt, hash: scryptSync(password, salt, 64).toString('base64url') };
    storage.set('auth', auth);
    storage.set('state', { members: [{ id: 'account-approved', name: 'Yuki', createdAt: new Date().toISOString(),
      account: { provider: 'email', key, preview: false } }] });
  });
  const path = '/api/admin/metrics';
  const actor = { 'X-Wishbook-Member': 'yuki' };
  assert.equal((await send(path, 'GET', undefined, actor)).status, 403);
  assert.equal((await send(path + '/reset', 'POST', undefined, actor)).status, 403);
  for (const [email, allowed] of [['yuki.tnak@gmail.com', true], ['staff@example.test', false], ['friend@example.test', false]]) {
    const response = await send(`/api/auth/email/${allowed ? 'signin' : 'signup'}`, 'POST', { email, name: 'Test Friend', password });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).isAdmin, allowed);
    const headers = { ...actor, Cookie: cookie(response) };
    assert.equal((await (await send('/api/auth/me', 'GET', undefined, headers)).json()).isAdmin, allowed);
    const data = await send(path, 'GET', undefined, headers);
    assert.equal(data.status, allowed ? 200 : 403);
    const reset = await send(path + '/reset', 'POST', undefined, headers);
    assert.equal(reset.status, allowed ? 200 : 403);
    if (allowed) {
      assert.equal(data.headers.get('cache-control'), 'no-store');
      const metrics = await data.json();
      assert.equal(metrics.users.recentSignups, 1);
      assert.equal(metrics.users.verifiedEmail, metrics.users.recentSignups);
      assert.ok(!JSON.stringify(metrics).includes(email));
      assert.deepEqual((await reset.json()).events, metrics.events);
    } else {
      process.env.ALLOW_PREVIEW_AUTH = 'true';
      assert.equal((await send(path, 'GET', undefined, headers)).status, 403);
    }
  }
});

test('Fresh production notebooks have no demo content and a Yuki-address signup is not automatically an admin', async (t) => {
  const send = await setup(t);
  assert.deepEqual(await (await send('/api/state')).json(), { members: [], groups: [], goals: [], checkins: [], unexpectedMoments: [] });
  const account = await send('/api/auth/email/signup', 'POST', { email: 'yuki.tnak@gmail.com', name: 'New user', password: 'strong-password-123' });
  assert.equal(account.status, 200);
  assert.equal((await account.json()).isAdmin, false);
  assert.equal((await send('/api/admin/metrics', 'GET', undefined, { Cookie: cookie(account) })).status, 403);
});

test('Preview metrics count accepted activity and reject unauthenticated or invalid events', async (t) => {
  const send = await setup(t, { ALLOW_PREVIEW_AUTH: 'true' });
  const path = '/api/admin/metrics';
  const actor = { 'X-Wishbook-Member': 'yuki' };
  const metrics = async () => {
    const response = await send(path, 'GET', undefined, actor);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await send(path)).status, 403);
  assert.equal((await send(path, 'GET', undefined, { 'X-Wishbook-Member': 'maya' })).status, 403);
  assert.equal((await (await send('/api/auth/me', 'GET', undefined, actor)).json()).isAdmin, true);
  const first = await metrics();
  const group = 'college';
  assert.equal((await send('/api/events', 'POST', { event: 'canvaClicks' })).status, 403);
  assert.equal((await send('/api/events', 'POST', { event: 'photoCheckins' }, actor)).status, 400);
  assert.equal((await send('/api/events', 'POST', { event: 'canvaClicks' }, { ...actor, Origin: 'https://wrong.example.test' })).status, 403);
  assert.equal((await send('/api/events', 'POST', { event: 'canvaClicks' }, actor)).status, 204);
  assert.equal((await send('/api/goals/bulk', 'POST', { groupId: group, authorId: 'yuki', year: 2026, category: 'Health', titles: ['Try 3 new sports'] }, actor)).status, 200);
  assert.equal((await send('/api/checkins', 'POST', { groupId: group, title: 'New gym visit', photo }, actor)).status, 200);
  assert.equal((await send('/api/profile', 'PATCH', { photo }, actor)).status, 200);
  assert.equal((await send('/api/groups', 'POST', { name: 'New friends', photo }, actor)).status, 200);
  const after = await metrics();
  for (const key of ['quickListSaves', 'photoCheckins', 'profilePhotoUploads', 'groupPhotoUploads', 'canvaClicks']) assert.equal(after.events[key], 1);
  assert.equal(after.goals.total, first.goals.total + 1);
  assert.equal(after.engagement.checkins, first.engagement.checkins + 1);
  assert.equal(after.engagement.photoCheckins, first.engagement.photoCheckins + 1);
  assert.equal(after.groups.private, first.groups.private + 1);
  assert.equal(after.trend.length, 7);
  assert.equal(after.trend.at(-1).goals, first.trend.at(-1).goals + 1);
  assert.equal(after.trend.at(-1).checkins, first.trend.at(-1).checkins + 1);
  assert.ok(after.users.dau >= 1 && after.users.dau <= after.users.wau && after.users.wau <= after.users.mau);
  assert.equal(after.groups.rows.find(({ name }) => name === 'New friends').members, 1);
  assert.equal((await send('/api/state', 'GET', undefined, actor).then((res) => res.json())).featureEvents, undefined);
  const resetPath = path + '/reset';
  assert.equal((await send(resetPath, 'POST', undefined, { 'X-Wishbook-Member': 'maya' })).status, 403);
  assert.equal((await send(resetPath, 'POST', undefined, { ...actor, Origin: 'https://wrong.example.test' })).status, 403);
  assert.deepEqual((await metrics()).events, after.events);
  const response = await send(resetPath, 'POST', undefined, actor);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { events, generatedAt: _resetTime, ...remaining } = await response.json();
  const { events: _previousEvents, generatedAt: _previousTime, ...previous } = after;
  assert.deepEqual(events, Object.fromEntries(Object.keys(after.events).map((key) => [key, 0])));
  assert.deepEqual(remaining, previous);
  assert.deepEqual((await metrics()).events, events);
  assert.equal((await send('/api/events', 'POST', { event: 'canvaClicks' }, actor)).status, 204);
  assert.equal((await metrics()).events.canvaClicks, 1);
});

test('An empty metrics snapshot has seven zero days and no invalid rates', () => {
  const data = metricsSnapshot({ members: [], groups: [], goals: [], checkins: [], unexpectedMoments: [] }, Date.UTC(2026, 0, 8));
  assert.equal(data.users.averageStreak, 0);
  assert.equal(data.goals.completion, 0);
  assert.equal(data.engagement.photoRate, 0);
  assert.deepEqual(data.groups.rows, []);
  assert.deepEqual(data.trend, Array.from({ length: 7 }, (_, i) => ({ day: `2026-01-0${i + 2}`, goals: 0, checkins: 0, signups: 0 })));
  assert.ok(Object.values(data.events).every((count) => count === 0));
});

test('Per-IP quotas cover auth POSTs, uploads and other writes', async (t) => {
  const send = await setup(t);
  const expectQuota = async (count, path, method, payload, expected) => {
    for (let i = 0; i < count; i++) assert.equal((await send(path, method, payload)).status, expected);
    const response = await send(path, method, payload, { 'X-Forwarded-For': '192.0.2.15' });
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get('Retry-After')) > 0);
  };
  await expectQuota(45, '/api/auth/email/signin', 'POST', { email: 'tester@example.test', password: 'wrong-password-123' }, 401);
  await expectQuota(20, '/api/profile', 'PATCH', { photo }, 401);
  await expectQuota(23, '/api/goals', 'POST', {}, 401);
  assert.equal((await send('/api/auth/me')).status, 200);
});

test('Production isolates private content and applies goal, check-in and group ownership rules', async (t) => {
  const send = await setup(t, { APP_BASE_URL: 'https://goals.example.test', SESSION_SECRET: 's'.repeat(48) });
  async function signIn(name) {
    const email = name.toLowerCase() + '@example.test';
    const signed = await send('/api/auth/email/signup', 'POST', { email, name, password: 'strong-password-123' });
    assert.equal(signed.status, 200);
    assert.match(signed.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/);
    const body = await signed.json();
    assert.equal(body.sessionToken, undefined);
    assert.equal(body.user.preview, false);
    return { user: body.user, headers: { Cookie: cookie(signed) } };
  }
  const owner = await signIn('Owner');
  const friend = await signIn('Friend');
  const outsider = await signIn('Outsider');
  const write = (account, path, method, body) => send('/api' + path, method, body, account.headers);
  const result = await write(owner, '/groups', 'POST', { name: 'Friend Circle', photo, visibility: 'public' });
  assert.equal(result.status, 200);
  const group = (await result.json()).groups.at(-1);
  const path = '/groups/' + group.id;
  assert.equal((await write(friend, path + '/join', 'POST', { memberId: friend.user.id })).status, 200);
  assert.equal((await write(friend, path, 'PATCH', { name: group.name, visibility: 'private' })).status, 403);
  assert.equal((await write(friend, path, 'DELETE')).status, 403);
  assert.equal((await write(owner, path, 'PATCH', { name: group.name, visibility: 'private' })).status, 200);
  const goalInput = { groupId: group.id, authorId: owner.user.id, year: 2026, category: 'Fun', titles: ['Read 12 books this year'] };
  assert.equal((await write(friend, '/goals/bulk', 'POST', goalInput)).status, 403);
  const created = await write(owner, '/goals', 'POST', goalInput);
  const goal = (await created.json()).goals.at(-1);
  assert.equal(goal.photoUrl, undefined);
  const goalPath = '/goals/' + goal.id;
  const svg = 'data:image/svg+xml;base64,PHN2Zy8+';
  assert.equal((await write(owner, '/goals', 'POST', { ...goalInput, photo: svg })).status, 400);
  assert.equal((await write(owner, goalPath, 'PATCH', { photo: svg })).status, 400);
  assert.equal((await write(friend, goalPath, 'PATCH', { photo })).status, 403);
  const addedPhoto = await write(owner, '/goals', 'POST', { ...goalInput, titles: ['Goal with a photo'], photo });
  assert.equal(addedPhoto.status, 200);
  const photographed = (await addedPhoto.json()).goals.at(-1);
  const imageGoalPath = '/goals/' + photographed.id;
  const replacedPhoto = await write(owner, imageGoalPath, 'PATCH', { photo });
  assert.equal(replacedPhoto.status, 200);
  const replacement = (await replacedPhoto.json()).goals.at(-1).photoUrl;
  assert.notEqual(replacement, photographed.photoUrl);
  const diskPath = (url) => join(send.dir, url.slice(1));
  await assert.rejects(stat(diskPath(photographed.photoUrl)), { code: 'ENOENT' });
  assert.equal((await send(replacement, 'GET', undefined, outsider.headers)).status, 404);
  const goalImage = await send(replacement, 'GET', undefined, friend.headers);
  assert.equal(goalImage.status, 200);
  assert.match(goalImage.headers.get('Content-Type'), /^image\/png/);
  assert.equal(goalImage.headers.get('X-Content-Type-Options'), 'nosniff');
  const removedPhoto = await write(owner, imageGoalPath, 'PATCH', { photo: null });
  assert.equal(removedPhoto.status, 200);
  assert.equal((await removedPhoto.json()).goals.at(-1).photoUrl, undefined);
  await assert.rejects(stat(diskPath(replacement)), { code: 'ENOENT' });
  const beforeDelete = await write(owner, imageGoalPath, 'PATCH', { photo });
  const deletedPhoto = (await beforeDelete.json()).goals.at(-1).photoUrl;
  assert.equal((await write(owner, imageGoalPath, 'DELETE')).status, 200);
  await assert.rejects(stat(diskPath(deletedPhoto)), { code: 'ENOENT' });
  assert.equal((await write(friend, goalPath, 'PATCH', { status: 'achieved' })).status, 403);
  assert.equal((await write(friend, goalPath, 'DELETE')).status, 403);
  assert.equal((await write(friend, goalPath + '/reactions', 'POST', { emoji: '🔥' })).status, 200);
  const checkinState = await write(owner, '/checkins', 'POST', { groupId: group.id, title: 'Book finished', photo });
  const checkin = (await checkinState.json()).checkins.at(-1);
  const checkinPath = '/checkins/' + checkin.id;
  assert.equal((await write(friend, checkinPath, 'DELETE')).status, 403);
  assert.equal((await write(friend, checkinPath + '/comments', 'POST', { text: 'Nice work!' })).status, 200);
  assert.equal((await write(friend, path + '/unexpected-moments', 'POST', { year: 2026, text: 'Unexpected reunion' })).status, 200);
  for (const [url, method, body] of [
    [path + '/join', 'POST', { memberId: outsider.user.id }], [goalPath, 'PATCH', { status: 'achieved' }], [goalPath, 'DELETE'],
    [checkinPath + '/comments', 'POST', { text: 'Hello' }], [checkinPath, 'DELETE'], [path + '/unexpected-moments', 'POST', { year: 2026, text: 'Hello' }],
  ]) assert.equal((await write(outsider, url, method, body)).status, 404);
  assert.deepEqual(await (await write(outsider, goalPath, 'DELETE')).json(),
    await (await write(outsider, '/goals/missing', 'DELETE')).json());
  for (const url of [group.imageUrl, checkin.photoUrl]) {
    assert.equal((await send(url, 'GET', undefined, outsider.headers)).status, 404);
    const image = await send(url, 'GET', undefined, friend.headers);
    assert.equal(image.status, 200);
    assert.match(image.headers.get('Content-Type'), /^image\/png/);
    assert.equal(image.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(image.headers.get('Content-Security-Policy'), 'sandbox');
  }
  const privateState = await (await send('/api/state?as=' + owner.user.id, 'GET', undefined, outsider.headers)).json();
  for (const field of ['groups', 'goals', 'checkins', 'unexpectedMoments']) assert.equal(privateState[field].some((item) => (item.groupId ?? item.id) === group.id), false);
  assert.equal(privateState.members.some((member) => member.id === owner.user.id), false);
  const memberState = await (await send('/api/state', 'GET', undefined, friend.headers)).json();
  assert.ok(memberState.members.some((member) => member.id === owner.user.id));
  assert.doesNotMatch(JSON.stringify(memberState), /"account":|"email":|"sessionToken":|"digest":|"secret":/);
});

test('Uploads enforce allowed raster format, byte signature, size and path shape', async (t) => {
  const send = await setup(t, { ALLOW_PREVIEW_AUTH: 'true' });
  const plain = Buffer.from('not an image').toString('base64');
  for (const photo of [`data:image/svg+xml;base64,${plain}`, `data:image/png;base64,${plain}`,
    'data:image/png;base64,' + Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')]) {
    assert.equal((await send('/api/profile', 'PATCH', { photo })).status, 400);
  }
  assert.equal((await send('/uploads/not-a-photo.svg')).status, 404);
});
