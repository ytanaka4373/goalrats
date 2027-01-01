import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHandler } from '../api/index.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');
const photo = `data:image/png;base64,${png.toString('base64')}`;
const cookie = (response, name) => response.headers.getSetCookie().find((item) => item.startsWith(name + '='))?.split(';')[0];
const dispatch = (path) => `/api/index?__goalrats_route=${encodeURIComponent(path)}`;

function configure(t, options) {
  const vars = { POSTGRES_URL: '', DATABASE_URL: '', VERCEL: '', NODE_ENV: 'production', ALLOW_PREVIEW_AUTH: 'true',
    RESEND_API_KEY: '', EMAIL_FROM: '', APP_BASE_URL: '', SESSION_SECRET: '', ...options };
  const previous = Object.fromEntries(Object.keys(vars).map((name) => [name, process.env[name]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

async function serve(t) {
  const server = createHandler().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, method = 'GET', payload, headers) => fetch(base + path, { method,
    headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
}

test('The API handler falls back to SQLite locally and reopens the saved notebook', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'goalrats-sqlite-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  configure(t, { DATA_DIR: dir, WISHBOOK_DATA_FILE: '' });
  const send = await serve(t);
  assert.equal((await send('/api/index')).status, 404);
  const create = await send(dispatch('/api/groups'), 'POST', { name: 'SQLite friends' });
  assert.equal(create.status, 200);
  const group = (await create.json()).groups.find(({ name }) => name === 'SQLite friends');
  assert.ok(group);
  assert.ok((await stat(join(dir, 'wishbook.sqlite'))).isFile());
  const restarted = await serve(t);
  const state = await (await restarted(dispatch('/api/state'))).json();
  assert.ok(state.groups.some(({ id }) => id === group.id));
});

test('The Vercel handler fails closed without Postgres', async (t) => {
  configure(t, { VERCEL: '1' });
  const send = await serve(t);
  const response = await send('/api/auth/me');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'GoalRats storage is temporarily unavailable.' });
});

const database = process.env.GOALRATS_TEST_DATABASE_URL;
test('Postgres persists auth, concurrent writes, metrics and private photos across handlers', { skip: !database }, async (t) => {
  configure(t, { VERCEL: '1', DATABASE_URL: database });
  const first = await serve(t);
  const second = await serve(t);
  const email = `${randomUUID()}@example.test`;
  const requested = await first(dispatch('/api/auth/email/request-code'), 'POST', { email, name: 'Test Friend' });
  assert.equal(requested.status, 200);
  const { previewCode } = await requested.json();
  const browser = { Cookie: cookie(requested, 'goalrats_preview') };
  const verified = await second('/api/auth/email/verify-code', 'POST', { email, code: previewCode, photo }, browser);
  assert.equal(verified.status, 200);
  const { user } = await verified.json();
  const auth = { Cookie: cookie(verified, 'goalrats_session') };
  assert.equal((await first('/api/auth/email/verify-code', 'POST', { email, code: previewCode }, browser)).status, 400);
  const me = await (await first('/api/auth/me', 'GET', undefined, auth)).json();
  assert.equal(me.user.id, user.id);

  const names = Array.from({ length: 6 }, () => randomUUID());
  await Promise.all(names.map(async (name, i) => {
    const response = await (i % 2 ? first : second)('/api/groups', 'POST', { name, photo }, auth);
    assert.equal(response.status, 200);
  }));
  const restarted = await serve(t);
  const state = await (await restarted('/api/state', 'GET', undefined, auth)).json();
  const groups = state.groups.filter(({ name }) => names.includes(name));
  assert.equal(groups.length, names.length);
  const group = groups[0];
  const add = await second('/api/checkins', 'POST', { groupId: group.id, title: 'First check-in', photo }, auth);
  assert.equal(add.status, 200);
  const checkin = (await add.json()).checkins.find(({ groupId }) => groupId === group.id);
  for (const url of [state.members.find(({ id }) => id === user.id).avatarUrl, group.imageUrl, checkin.photoUrl]) {
    assert.equal((await restarted(dispatch(url))).status, 404);
    const image = await restarted(dispatch(url), 'GET', undefined, auth);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(image.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  }
  const limit = Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)]);
  const tooBig = await second('/api/checkins', 'POST', { groupId: group.id, title: 'Too big',
    photo: `data:image/png;base64,${limit.toString('base64')}` }, auth);
  assert.equal(tooBig.status, 400);
  assert.match((await tooBig.json()).error, /up to 3 MB/);
  const metrics = await (await restarted('/api/admin/metrics', 'GET', undefined, { 'X-Wishbook-Member': 'yuki' })).json();
  assert.ok(metrics.events.groupPhotoUploads >= groups.length);
  assert.ok(metrics.events.photoCheckins > 0);
  assert.equal((await first(`/api/groups/${group.id}`, 'DELETE', undefined, auth)).status, 200);
  assert.equal((await second(group.imageUrl, 'GET', undefined, auth)).status, 404);
  assert.equal((await second(checkin.photoUrl, 'GET', undefined, auth)).status, 404);
  assert.equal((await restarted('/api/auth/logout', 'POST', undefined, auth)).status, 200);
  assert.equal((await (await first('/api/auth/me', 'GET', undefined, auth)).json()).user, null);
});
