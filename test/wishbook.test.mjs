import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/index.mjs';
import { seed } from '../server/seed.mjs';
import { activeStreak, rankMembers } from '../src/activity-stats.mjs';
import { goalTitleLength, hasMeasurableTarget } from '../src/goal-title.mjs';
import { parseQuickList, quickListEntries, quickListOverflow } from '../src/quick-list.mjs';
import { cardPages, goalSheetSection, recapSections } from '../src/recap-data.mjs';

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
  const call = async (path, method = 'GET', body, member = 'yuki') => {
    const response = await fetch(`${url}/api${path}`, {
      method, headers: { 'X-Wishbook-Member': member, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return [response.status, await response.json()];
  };
  return { call, file, url };
}

const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
function cookie(response, name) {
  return response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`))?.split(';')[0];
}

function providerEnv(t, values = {}) {
  const keys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'APP_BASE_URL', 'RESEND_API_KEY', 'EMAIL_FROM'];
  const old = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const set = (env) => {
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  };
  set(values);
  t.after(() => set(old));
}

test('Preview sign-in is browser-scoped; sessions persist and sign-out revokes them', async (t) => {
  providerEnv(t);
  const { url, file } = await setup(t);
  const me = (headers) => fetch(`${url}/api/auth/me`, { headers }).then((res) => res.json());
  const demo = (body, headers) => fetch(`${url}/api/auth/demo-signin`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.deepEqual(await me(), { user: null, providers: { google: false, linkedin: false }, emailDelivery: 'preview', previewAllowed: true });
  const details = { provider: 'google', name: 'Preview User', email: 'preview@example.test', photo };
  assert.equal((await demo({})).status, 400);
  assert.equal((await demo({ ...details, provider: 'invalid' })).status, 400);
  assert.equal((await demo({ ...details, photo: 'wrong' })).status, 400);
  assert.equal((await demo(details, { Origin: 'https://other.example' })).status, 403);
  const signed = await demo(details);
  assert.equal(signed.status, 200);
  const { user } = await signed.json();
  assert.equal(user.preview, true);
  const session = cookie(signed, 'goalrats_session');
  const browser = cookie(signed, 'goalrats_preview');
  assert.match(signed.headers.getSetCookie().find((item) => item.startsWith('goalrats_session=')), /HttpOnly; SameSite=Lax/i);
  assert.deepEqual((await me({ Cookie: session })).user, user);
  assert.equal((await me({ Cookie: `${session}x` })).user, null);
  const headers = { Cookie: session, 'X-Wishbook-Member': 'yuki' };
  const saved = await fetch(`${url}/api/state`, { headers }).then((res) => res.json());
  const member = saved.members.find(({ id }) => id === user.id);
  assert.match(member.avatarUrl, /^\/uploads\//);
  assert.equal(member.account, undefined);
  assert.equal((await fetch(url + member.avatarUrl, { headers })).status, 200);
  assert.equal((await fetch(url + member.avatarUrl)).status, 404);
  assert.equal((await fetch(`${url}/api/state`, { headers: { 'X-Wishbook-Member': user.id } })).status, 401);
  const restored = createApp(file).listen(0, '127.0.0.1');
  await once(restored, 'listening');
  try {
    const result = await fetch(`http://127.0.0.1:${restored.address().port}/api/auth/me`, { headers }).then((res) => res.json());
    assert.deepEqual(result.user, user);
  } finally { await new Promise((resolve) => restored.close(resolve)); }
  const signout = await fetch(`${url}/api/auth/logout`, { method: 'POST', headers });
  assert.equal(signout.status, 200);
  assert.equal((await signout.json()).user, null);
  assert.equal((await me(headers)).user, null);
  const same = await demo({ ...details, photo: undefined }, { Cookie: browser });
  assert.equal((await same.json()).user.id, user.id);
  const other = await demo({ ...details, photo: undefined });
  assert.notEqual((await other.json()).user.id, user.id);
});

test('Email preview codes are single-use, browser scoped and create persistent accounts', async (t) => {
  providerEnv(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { url, file } = await setup(t);
  const post = (path, body, headers = {}) => fetch(`${url}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const request = (email, name, browser) => post('email/request-code', { email, name }, browser ? { Cookie: browser } : {});
  const verify = (email, code, browser, details) => post('email/verify-code', { email, code, ...details }, browser ? { Cookie: browser } : {});
  const email = 'verified@example.test';
  assert.equal((await request('invalid')).status, 400);
  assert.equal((await verify(email, '123456')).status, 400);
  const sent = await request(' Verified@Example.Test ', 'Verified Friend');
  assert.equal(sent.status, 200);
  const browser = cookie(sent, 'goalrats_preview');
  const { previewCode, delivery, expiresInSeconds } = await sent.json();
  assert.match(previewCode, /^\d{6}$/);
  assert.equal(delivery, 'preview');
  assert.equal(expiresInSeconds, 600);
  const limited = await request(email, undefined, browser);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  assert.equal((await verify(email, previewCode)).status, 400);
  const wrong = previewCode === '000000' ? '999999' : '000000';
  const rejected = await verify(email, wrong, browser);
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /Incorrect code/);
  assert.equal((await verify(email, previewCode, browser, { photo: 'invalid' })).status, 400);
  const signed = await verify(email, previewCode, browser, { photo });
  assert.equal(signed.status, 200);
  const { user, sessionToken } = await signed.json();
  assert.deepEqual(user, { id: user.id, name: 'Verified Friend', provider: 'email', preview: true });
  assert.ok(cookie(signed, 'goalrats_session'));
  assert.equal((await verify(email, previewCode, browser)).status, 400);
  const headers = { Authorization: `Bearer ${sessionToken}` };
  const restored = createApp(file).listen(0, '127.0.0.1');
  await once(restored, 'listening');
  try {
    const base = `http://127.0.0.1:${restored.address().port}`;
    assert.deepEqual((await (await fetch(base + '/api/auth/me', { headers })).json()).user, user);
  } finally { await new Promise((resolve) => restored.close(resolve)); }
  assert.equal((await post('logout', {}, headers)).status, 200);
  assert.equal((await (await fetch(url + '/api/auth/me', { headers })).json()).user, null);
  t.mock.timers.tick(60_000);
  const second = await request(email, undefined, browser);
  assert.equal(second.status, 200);
  const again = await verify(email, (await second.json()).previewCode, browser);
  assert.deepEqual((await again.json()).user, user);
  const other = await request(email);
  assert.notEqual((await (await verify(email, (await other.json()).previewCode, cookie(other, 'goalrats_preview'))).json()).user.id, user.id);
});

test('Email challenges expire, lock after five guesses and enforce resend limits', async (t) => {
  providerEnv(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { url, file } = await setup(t);
  const email = 'limits@example.test';
  let browser;
  const post = (path, code) => fetch(`${url}/api/auth/email/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(browser ? { Cookie: browser } : {}) }, body: JSON.stringify({ email, code }),
  });
  const first = await post('request-code');
  browser = cookie(first, 'goalrats_preview');
  const { previewCode } = await first.json();
  const persisted = JSON.parse(await readFile(file + '.auth', 'utf8'));
  const [{ challenge }] = Object.values(persisted.emailCodes);
  assert.equal(challenge.attempts, 5);
  assert.equal(challenge.expires, Date.now() + 600_000);
  assert.match(challenge.digest, /^[\w-]{43}$/);
  assert.equal(Object.values(challenge).includes(previewCode), false);
  t.mock.timers.tick(600_000);
  const expired = await post('verify-code', previewCode);
  assert.equal(expired.status, 400);
  assert.match((await expired.json()).error, /expired/);

  const renewed = await post('request-code');
  assert.equal(renewed.status, 200);
  const current = (await renewed.json()).previewCode;
  for (let i = 0; i < 5; i++) {
    const rejected = await post('verify-code', current === '000000' ? '999999' : '000000');
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, i === 4 ? /Too many incorrect codes/ : /Incorrect code/);
  }
  assert.equal((await post('verify-code', current)).status, 400);
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(60_000);
    assert.equal((await post('request-code')).status, 200);
  }
  t.mock.timers.tick(60_000);
  assert.equal((await post('request-code')).status, 429);
});

test('Resend sends only to the requested address and never returns a preview code', async (t) => {
  providerEnv(t, { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'GoalRats <mail@example.test>' });
  const { url } = await setup(t);
  const realFetch = fetch;
  const deliveries = [];
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    if (target !== 'https://api.resend.com/emails') return realFetch(target, options);
    deliveries.push({ ...JSON.parse(options.body), authorization: options.headers.Authorization });
    return new Response(null, { status: deliveries.length === 1 ? 200 : 503 });
  });
  const email = 'inbox@example.test';
  const post = (path, body) => fetch(`${url}/api/auth/email/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const sent = await (await post('request-code', { email })).json();
  assert.equal(sent.delivery, 'resend');
  assert.equal(Object.hasOwn(sent, 'previewCode'), false);
  assert.deepEqual(deliveries[0].to, [email]);
  assert.equal(deliveries[0].authorization, 'Bearer test-key');
  const signed = await post('verify-code', { email, code: deliveries[0].text.match(/\b\d{6}\b/)[0] });
  assert.equal(signed.status, 200);
  assert.equal((await signed.json()).user.preview, false);
  const failed = await post('request-code', { email: 'failure@example.test' });
  assert.equal(failed.status, 503);
  assert.equal(Object.hasOwn(await failed.json(), 'previewCode'), false);
  delete process.env.EMAIL_FROM;
  assert.equal((await post('request-code', { email })).status, 503);
});

test('HTTPS embeds can sign in and use a preview session without third-party cookies', async (t) => {
  const origin = 'https://wishbook--i9cv4gou.preview.devinapps.com';
  providerEnv(t, { APP_BASE_URL: origin });
  const { url } = await setup(t);
  const headers = { Origin: origin, 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' };
  const me = (authorization) => fetch(`${url}/api/auth/me`, { headers: { Authorization: authorization } }).then((res) => res.json());
  for (const provider of ['google', 'linkedin']) {
    const signed = await fetch(`${url}/api/auth/demo-signin`, { method: 'POST', headers,
      body: JSON.stringify({ provider, name: 'Embedded User', email: 'embedded@example.test', photo }) });
    assert.equal(signed.status, 200);
    const cookies = signed.headers.getSetCookie();
    assert.match(cookies.find((value) => value.startsWith('goalrats_session=')), /HttpOnly; Secure; SameSite=None/);
    assert.match(cookies.find((value) => value.startsWith('goalrats_preview=')), /Secure; Partitioned; SameSite=None/);
    const { user, sessionToken } = await signed.json();
    const authorization = `Bearer ${sessionToken}`;
    assert.equal(user.provider, provider);
    assert.deepEqual((await me(authorization)).user, user);
    assert.equal((await me(authorization + 'x')).user, null);
    const state = await fetch(`${url}/api/state`, { headers: { Authorization: authorization, 'X-Wishbook-Member': user.id } });
    assert.equal(state.status, 200);
    const { avatarUrl } = (await state.json()).members.find(({ id }) => id === user.id);
    assert.equal((await fetch(url + avatarUrl, { headers: { Authorization: authorization } })).status, 200);
    const logout = (extra = {}) => fetch(`${url}/api/auth/logout`, { method: 'POST', headers: { ...headers, Authorization: authorization, ...extra } });
    assert.equal((await logout({ Origin: 'https://other.example' })).status, 403);
    assert.deepEqual((await me(authorization)).user, user);
    assert.equal((await logout()).status, 200);
    assert.equal((await me(authorization)).user, null);
  }
});

test('Configured Google and LinkedIn exchange a valid callback and store the provider profile photo', async (t) => {
  providerEnv(t, { GOOGLE_CLIENT_ID: 'test-google', GOOGLE_CLIENT_SECRET: 'fake-google', LINKEDIN_CLIENT_ID: 'test-linkedin',
    LINKEDIN_CLIENT_SECRET: 'fake-linkedin', APP_BASE_URL: 'https://goals.example.test' });
  const { url } = await setup(t);
  const realFetch = globalThis.fetch;
  const exchanges = [];
  t.mock.method(globalThis, 'fetch', (input, options) => {
    if (input.startsWith(url)) return realFetch(input, options);
    if (input.endsWith('token') || input.endsWith('accessToken')) {
      exchanges.push(options.body);
      return Promise.resolve(Response.json({ access_token: 'fixture-token' }));
    }
    assert.match(input, /userinfo$/);
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    return Promise.resolve(Response.json({ sub: 'same-sub', name: 'OAuth User', picture: 'https://images.example.test/profile.png' }));
  });
  const providerIds = [];
  for (const provider of ['google', 'linkedin']) {
    const callback = `/auth/${provider}/callback`;
    const denied = await fetch(`${url}/api/auth/demo-signin`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider, name: 'OAuth User', email: 'preview@example.test' }) });
    assert.equal(denied.status, 403);
    const start = await fetch(`${url}/auth/${provider}`, { redirect: 'manual' });
    const target = new URL(start.headers.get('location'));
    assert.equal(target.hostname, provider === 'google' ? 'accounts.google.com' : 'www.linkedin.com');
    assert.equal(target.searchParams.get('redirect_uri'), `https://goals.example.test${callback}`);
    assert.ok(target.searchParams.get('state'));
    assert.match(start.headers.getSetCookie()[0], /HttpOnly; Secure; SameSite=Lax/i);
    const headers = { Cookie: cookie(start, 'goalrats_oauth') };
    const invalid = await fetch(`${url}${callback}?code=fixture&state=invalid`, { headers, redirect: 'manual' });
    assert.equal(invalid.headers.get('location'), '/?auth=failed');
    const signed = await fetch(`${url}${callback}?code=fixture&state=${target.searchParams.get('state')}`, { headers, redirect: 'manual' });
    assert.equal(signed.headers.get('location'), '/?group=home');
    const exchange = exchanges.at(-1);
    assert.equal(exchange.get('code'), 'fixture');
    assert.equal(Boolean(exchange.get('code_verifier')), provider === 'google');
    const session = { Cookie: cookie(signed, 'goalrats_session') };
    const { user, providers } = await fetch(`${url}/api/auth/me`, { headers: session }).then((res) => res.json());
    assert.deepEqual(providers, { google: true, linkedin: true });
    assert.equal(user.provider, provider);
    assert.equal(user.preview, false);
    const state = await fetch(`${url}/api/state`, { headers: session }).then((res) => res.json());
    assert.equal(state.members.find((member) => member.id === user.id).avatarUrl, 'https://images.example.test/profile.png');
    const privateGroup = await fetch(`${url}/api/groups`, { method: 'POST', headers: { ...session, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Account notebook', photo }) }).then((res) => res.json());
    const group = privateGroup.groups.at(-1);
    assert.deepEqual(group.memberIds, [user.id]);
    assert.equal((await fetch(url + group.imageUrl)).status, 404);
    assert.equal((await fetch(url + group.imageUrl, { headers: session })).status, 200);
    providerIds.push(user.id);
  }
  assert.equal(exchanges.length, 2);
  assert.notEqual(...providerIds);
});

test('Profile and group photos validate, persist, replace and remove without changing goals', async (t) => {
  const { call, file, url } = await setup(t);
  const [, initial] = await call('/state');
  assert.equal((await call('/profile', 'PATCH', {}))[0], 400);
  assert.equal((await call('/profile', 'PATCH', { photo: 'bad' }))[0], 400);
  const [, profile] = await call('/profile', 'PATCH', { photo });
  const avatarOf = (state) => state.members.find(({ id }) => id === 'yuki').avatarUrl;
  assert.match(avatarOf(profile), /^\/uploads\//);
  assert.equal((await fetch(url + avatarOf(profile))).status, 200);
  const [, changed] = await call('/profile', 'PATCH', { photo });
  assert.notEqual(avatarOf(changed), avatarOf(profile));
  assert.equal((await fetch(url + avatarOf(profile))).status, 404);
  const [, cleared] = await call('/profile', 'PATCH', { photo: null });
  assert.equal(avatarOf(cleared), undefined);
  assert.equal((await call('/groups', 'POST', { name: 'Invalid photo', photo: 'bad' }))[0], 400);
  const [, created] = await call('/groups', 'POST', { name: 'Photo group', photo });
  const group = created.groups.at(-1);
  assert.match(group.imageUrl, /^\/uploads\//);
  assert.equal((await fetch(url + group.imageUrl)).status, 200);
  assert.equal((await fetch(`${url}${group.imageUrl}?as=maya`)).status, 404);
  const path = `/groups/${group.id}`;
  assert.equal((await call(path, 'PATCH', { name: group.name, photo: 'bad' }))[0], 400);
  const [, publicState] = await call(path, 'PATCH', { name: group.name, visibility: 'public' });
  assert.equal(publicState.groups.at(-1).imageUrl, group.imageUrl);
  assert.equal((await fetch(`${url}${group.imageUrl}?as=maya`)).status, 200);
  const [, removed] = await call(path, 'PATCH', { name: group.name, photo: null });
  assert.equal(removed.groups.at(-1).imageUrl, undefined);
  assert.equal((await fetch(url + group.imageUrl)).status, 404);
  const [, updated] = await call(path, 'PATCH', { name: group.name, photo });
  const updatedPhoto = updated.groups.at(-1).imageUrl;
  assert.equal(JSON.parse(await readFile(file, 'utf8')).groups.at(-1).imageUrl, updatedPhoto);
  const [, deleted] = await call(path, 'DELETE');
  assert.equal((await fetch(url + updatedPhoto)).status, 404);
  assert.deepEqual(deleted.goals, initial.goals);
  assert.deepEqual(deleted.checkins, initial.checkins);
});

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

test('Goal law counts visible characters, checks actual Quick List line numbers, and nudges only on targets', () => {
  const title = '👩🏾‍💻'.repeat(144);
  assert.equal(goalTitleLength(`  ${title}  `), 144);
  assert.equal(goalTitleLength('e\u0301'), 1);
  assert.equal(goalTitleLength(''), 0);
  assert.equal(quickListOverflow(quickListEntries(`1. ${title}\n\n- Read 4 books`)), undefined);
  assert.deepEqual(quickListOverflow(quickListEntries(`1. ${title}\n\n- ${title}a`)), { line: 3, length: 145 });
  assert.equal(quickListOverflow([]), undefined);
  assert.equal(hasMeasurableTarget('Run 21K by Oct'), true);
  assert.equal(hasMeasurableTarget('Finish by Oct'), true);
  assert.equal(hasMeasurableTarget('Read ٣ books'), true);
  assert.equal(hasMeasurableTarget('Learn to paint by practicing'), false);
  assert.equal(hasMeasurableTarget(''), false);
});

test('Single create, bulk and edits accept 144 characters and reject 145 without partial saves', async (t) => {
  const legacy = seed();
  legacy.goals[0].title = 'L'.repeat(150);
  const { call, file } = await setup(t, legacy);
  const details = { groupId: 'college', authorId: 'yuki', year: 2026, category: 'Fun' };
  const exact = 'é'.repeat(144);
  const tooLong = exact + 'a';
  const [tooLongCode] = await call('/goals', 'POST', { ...details, titles: [tooLong] });
  assert.equal(tooLongCode, 400);
  const [singleCode, single] = await call('/goals', 'POST', { ...details, titles: [` ${exact} `] });
  assert.equal(singleCode, 200);
  const goal = single.goals.at(-1);
  assert.equal(goal.title, exact);
  assert.equal((await call('/goals/bulk', 'POST', { ...details, titles: [] }))[0], 400);
  const [badBulkCode, badBulk] = await call('/goals/bulk', 'POST', { ...details, titles: [exact, tooLong] });
  assert.equal(badBulkCode, 400);
  assert.match(badBulk.error, /Goal 2: 145 \/ 144/);
  assert.equal((await call('/state'))[1].goals.length, single.goals.length);
  const [bulkCode, bulk] = await call('/goals/bulk', 'POST', { ...details, titles: [exact, 'Learn to paint'] });
  assert.equal(bulkCode, 200);
  assert.deepEqual(bulk.goals.slice(-2).map(({ title }) => title), [exact, 'Learn to paint']);
  assert.equal((await call(`/goals/${goal.id}`, 'PATCH', { title: tooLong }))[0], 400);
  const [editCode, edited] = await call(`/goals/${goal.id}`, 'PATCH', { title: '🎉'.repeat(144) });
  assert.equal(editCode, 200);
  assert.equal(edited.goals.find(({ id }) => id === goal.id).title, '🎉'.repeat(144));
  assert.equal((await call('/goals/seed-1', 'PATCH', { status: 'achieved' }))[0], 200);
  assert.equal((await call('/goals/seed-1', 'PATCH', { status: 'rolled_over' }))[0], 400);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).goals[0].title, legacy.goals[0].title);
});

test('Artwork decorates built-in demo accounts only without rewriting data or overriding photo choices', async (t) => {
  const existing = seed();
  existing.members.find(({ id }) => id === 'maya').avatarUrl = 'https://images.example.test/maya.png';
  const { call, file } = await setup(t, existing);
  const [, state] = await call('/state');
  assert.equal(state.members.find(({ id }) => id === 'yuki').avatarUrl, undefined);
  assert.equal(state.members.find(({ id }) => id === 'maya').avatarUrl, 'https://images.example.test/maya.png');
  assert.equal(state.members.find(({ id }) => id === 'kenji').avatarUrl, '/demo/portraits.svg#kenji');
  assert.equal(state.groups.find(({ id }) => id === 'book-club').imageUrl, '/canva/book-club.webp');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), existing);
  const [, withoutPortrait] = await call('/profile', 'PATCH', { photo: null }, 'kenji');
  assert.equal(withoutPortrait.members.find(({ id }) => id === 'kenji').avatarUrl, undefined);
  const [, withoutCover] = await call('/groups/book-club', 'PATCH', { name: '2026 Book Club', photo: null }, 'maya');
  assert.equal(withoutCover.groups.find(({ id }) => id === 'book-club').imageUrl, undefined);
  const [, again] = await call('/state');
  assert.equal(again.groups.find(({ id }) => id === 'book-club').imageUrl, undefined);
});

test('Creating goals in multiple groups is atomic and preserves distinct group copies', async (t) => {
  const { call } = await setup(t);
  const [, before] = await call('/state');
  const input = { groupIds: ['college', 'runners'], authorId: 'yuki', year: 2026, category: 'Fun', titles: ['Try 3 new recipes', 'Read 12 books'] };
  for (const [change, code] of [
    [{ groupIds: [] }, 400], [{ groupIds: ['college', 'college'] }, 400], [{ groupIds: ['college', 'missing'] }, 404],
    [{ groupIds: ['college', 'builders'] }, 403], [{ authorId: 'maya' }, 403],
    [{ titles: ['Good title', 'x'.repeat(145)] }, 400],
  ]) assert.equal((await call('/goals/bulk', 'POST', { ...input, ...change }))[0], code);
  assert.deepEqual((await call('/state'))[1].goals, before.goals);
  const [code, after] = await call('/goals/bulk', 'POST', input);
  assert.equal(code, 200);
  const added = after.goals.slice(before.goals.length);
  assert.equal(new Set(added.map(({ id }) => id)).size, 4);
  assert.deepEqual(added.map(({ groupId, title }) => [groupId, title]),
    input.groupIds.flatMap((id) => input.titles.map((title) => [id, title])));
});

test('Matching goals sync title, category and status without copying group-specific data', async (t) => {
  const input = { authorId: 'yuki', year: 2026, category: 'Fun', titles: ['Write a café guide'] };
  const state = seed();
  const { call } = await setup(t, state);
  async function add(groupId, changes) {
    const [code, result] = await call('/goals', 'POST', { ...input, groupId, ...changes });
    assert.equal(code, 200);
    return result.goals.at(-1);
  }
  const college = await add('college', { notes: 'College-only notes' });
  const duplicate = await add('college', {});
  const runners = await add('runners', { titles: ['WRITE   A CAFE\u0301 GUIDE'], notes: 'Runners-only notes' });
  const anotherYear = await add('tokyo', { year: 2027 });
  const anotherAuthor = await add('college', { authorId: 'maya' });
  const update = (id, body) => call('/goals/' + id, 'PATCH', body);
  const [status, result] = await update(college.id, { title: 'Write 12 café guides', category: 'Creative', status: 'achieved', notes: 'New local notes', yearEndNote: 'Local memory' });
  assert.equal(status, 200);
  const find = (snapshot, id) => snapshot.goals.find((goal) => goal.id === id);
  assert.equal(find(result, college.id).notes, 'New local notes');
  const shared = find(result, runners.id);
  assert.equal(shared.title, 'Write 12 café guides');
  assert.equal(shared.status, 'achieved');
  assert.equal(shared.category, 'Creative');
  assert.equal(shared.notes, 'Runners-only notes');
  assert.equal(shared.yearEndNote, undefined);
  for (const goal of [duplicate, anotherYear, anotherAuthor]) assert.deepEqual(find(result, goal.id), goal);
  const [rollover, rolled] = await update(runners.id, { status: 'rolled_over' });
  assert.equal(rollover, 200);
  for (const goal of [college, runners]) {
    const copy = find(rolled, find(rolled, goal.id).rolloverId);
    assert.equal(copy.groupId, goal.groupId);
    assert.equal(copy.year, 2027);
  }
  assert.equal((await update(college.id, { status: 'in_progress' }))[0], 409);
  assert.deepEqual((await call('/state'))[1].goals, rolled.goals);
  const [undo, undone] = await update(college.id, { status: 'in_progress', undoRollover: 'remove' });
  assert.equal(undo, 200);
  assert.equal(undone.goals.length, rolled.goals.length - 2);
  assert.equal(find(undone, runners.id).status, 'in_progress');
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

test('Unexpected moments seed legacy demos, persist by group and year, and follow group access', async (t) => {
  const { unexpectedMoments: _moments, ...legacy } = seed();
  const { call, file } = await setup(t, legacy);
  const path = '/groups/college/unexpected-moments';
  const [, initial] = await call('/state');
  assert.ok(initial.unexpectedMoments.some((item) => item.groupId === 'college' && item.year === 2026));
  assert.deepEqual(initial.goals, legacy.goals);
  assert.equal((await call(path, 'POST', { year: 2026, text: ' ' }))[0], 400);
  assert.equal((await call(path, 'POST', { year: '2026', text: 'A memory' }))[0], 400);
  assert.equal((await call(path, 'POST', { year: 2026, text: 'a'.repeat(241) }))[0], 400);
  assert.equal((await call(path, 'POST', { year: 2026, text: 'Private' }, 'kenji'))[0], 404);
  assert.equal((await call('/groups/book-club/unexpected-moments', 'POST', { year: 2026, text: 'Not a member' }))[0], 403);
  const [code, updated] = await call(path, 'POST', { year: 2027, text: '  Surprise reunion  ' });
  assert.equal(code, 200);
  const moment = updated.unexpectedMoments.at(-1);
  assert.deepEqual({ ...moment, id: undefined }, { id: undefined, groupId: 'college', year: 2027, text: 'Surprise reunion' });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).unexpectedMoments.at(-1), moment);
  const [, outside] = await call('/state', 'GET', undefined, 'kenji');
  assert.ok(outside.unexpectedMoments.every(({ groupId }) => groupId !== 'college'));
  const [, removed] = await call('/groups/college', 'DELETE');
  assert.ok(removed.unexpectedMoments.every(({ groupId }) => groupId !== 'college'));
  assert.ok(JSON.parse(await readFile(file, 'utf8')).unexpectedMoments.every(({ groupId }) => groupId !== 'college'));
});

test('Annual Recap summarizes five sections, scopes activity to the year, and paginates exports', () => {
  const members = [{ id: 'a', name: 'Ari' }, { id: 'b', name: 'Bea' }];
  const group = { groupId: 'group', year: 2026 };
  const goals = [
    { ...group, authorId: 'a', status: 'achieved', title: 'Read 12 books', yearEndNote: 'We met the author' },
    { ...group, authorId: 'b', status: 'rolled_over', title: 'Visit Kyoto', rolloverId: 'copy' },
    { ...group, id: 'copy', year: 2027, authorId: 'b', status: 'not_started' },
    { ...group, groupId: 'other', authorId: 'a', status: 'achieved' },
  ];
  const checkin = (authorId, date, reactions = {}, title) => ({ ...group, authorId, createdAt: date + 'T10:00:00Z', title, reactions });
  const checkins = [
    checkin('a', '2026-12-29', { '🎉': 3 }, 'Book-club party'),
    checkin('a', '2026-12-30', {}, 'Reading'),
    checkin('a', '2026-12-30', {}, 'Rereading'),
    checkin('b', '2026-12-31', { '🔥': 2 }, 'Trip planning'),
    checkin('a', '2027-01-01', { '🎉': 10 }, 'Next year'),
  ];
  const unexpectedMoments = [{ ...group, text: 'A midnight picnic' }, { ...group, year: 2027, text: 'Next year' }];
  const [stats, achieved, changed, unexpected, memories] = recapSections('group', 2026, { members, goals, checkins, unexpectedMoments });
  assert.deepEqual(stats.metrics.map(({ value }) => value), ['50%', '1 / 2', '4', '2d']);
  assert.deepEqual(achieved.rows.map(({ text }) => text), ['Ari · 1 / 1 achieved', 'Bea · 0 / 1 achieved', 'Read 12 books']);
  assert.equal(achieved.rows[0].detail, 'Goal Crusher · Big Dreamer');
  assert.deepEqual(changed.rows, [{ text: 'Visit Kyoto', detail: 'Bea · Rolled over to 2027', mark: 'arrow' }]);
  assert.deepEqual(unexpected.rows.map(({ text }) => text), ['A midnight picnic']);
  assert.deepEqual(memories.rows.map(({ text }) => text), ['We met the author', 'Book-club party', 'Trip planning']);
  const notFound = recapSections('missing', 2026, { members, goals, checkins, unexpectedMoments });
  assert.deepEqual(notFound[0].metrics.map(({ value }) => value), ['0%', '0 / 0', '0', '0d']);
  assert.deepEqual(notFound.slice(1).map((slide) => cardPages(slide, false)), [[[]], [[]], [[]], [[]]]);
  const sheet = goalSheetSection([...Array(7)].map(() => goals[0]), 3);
  assert.deepEqual(cardPages(sheet, true).map((page) => page.length), [6, 1]);
  assert.deepEqual(cardPages(sheet, false).map((page) => page.length), [3, 3, 1]);
});

test('Group management validates renames and removes only goals belonging to the removed member or deleted group', async (t) => {
  const { call } = await setup(t);
  const [, initial] = await call('/state');
  assert.equal((await call('/groups/college', 'PATCH', { name: ' ' }))[0], 400);
  assert.equal((await call('/groups/missing', 'PATCH', { name: 'New' }))[0], 404);
  const [renamedStatus, renamed] = await call('/groups/college', 'PATCH', { name: ' Classmates ' });
  assert.equal(renamedStatus, 200);
  assert.equal(renamed.groups.find((group) => group.id === 'college').name, 'Classmates');
  const [removedStatus, removed] = await call('/groups/college/members/yuki', 'DELETE', undefined, 'maya');
  assert.equal(removedStatus, 200);
  assert.equal(removed.groups.find((group) => group.id === 'college').memberIds.includes('yuki'), false);
  assert.deepEqual(removed.members, initial.members);
  assert.deepEqual(removed.goals, initial.goals.filter((goal) => goal.groupId !== 'college' || goal.authorId !== 'yuki'));
  assert.equal((await call('/groups/college/members/yuki', 'DELETE', undefined, 'maya'))[0], 404);
  const [deletedStatus, deleted] = await call('/groups/college', 'DELETE', undefined, 'maya');
  assert.equal(deletedStatus, 200);
  assert.equal(deleted.groups.some((group) => group.id === 'college'), false);
  assert.deepEqual(deleted.goals, initial.goals.filter((goal) => goal.groupId !== 'college'));
  assert.equal((await call('/groups/college', 'DELETE'))[0], 404);
  const [, created] = await call('/groups', 'POST', { name: 'Solo', memberId: 'yuki' });
  assert.equal((await call(`/groups/${created.groups.at(-1).id}/members/yuki`, 'DELETE'))[0], 400);
});

test('Legacy notebooks gain example check-ins without replacing their existing goals', async (t) => {
  const { checkins: _checkins, ...legacy } = seed();
  legacy.groups = legacy.groups.slice(0, 3);
  legacy.goals = legacy.goals.filter((goal) => legacy.groups.some((group) => group.id === goal.groupId));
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

test('Public groups are discoverable and can be joined and left; private groups cannot be joined', async (t) => {
  const { call, url } = await setup(t);
  const [, initial] = await call('/state');
  assert.equal(initial.groups.find((group) => group.id === 'college').visibility, 'private');
  assert.equal(initial.groups.find((group) => group.id === 'runners').visibility, 'public');
  assert.equal(initial.groups.find((group) => group.id === 'tokyo').visibility, 'public');
  const path = '/groups/book-club';
  const book = initial.groups.find((group) => group.id === 'book-club');
  assert.equal(book.visibility, 'public');
  assert.ok(!book.memberIds.includes('yuki'));
  const example = initial.checkins.find((item) => item.groupId === book.id);
  assert.ok(example);
  assert.equal((await call(`/checkins/${example.id}/comments`, 'POST', { text: 'Hello' }))[0], 403);
  assert.equal((await call(path + '/join', 'POST'))[0], 400);
  assert.equal((await call(path + '/join', 'POST', { memberId: 'unknown' }))[0], 400);
  assert.equal((await call('/groups/college/join', 'POST', { memberId: 'kenji' }, 'kenji'))[0], 403);
  const [joinedStatus, joined] = await call(path + '/join', 'POST', { memberId: 'yuki' });
  assert.equal(joinedStatus, 200);
  assert.ok(joined.groups.find((group) => group.id === book.id).memberIds.includes('yuki'));
  assert.equal((await call(path + '/join', 'POST', { memberId: 'yuki' }))[0], 409);
  assert.equal((await call(`/checkins/${example.id}/comments`, 'POST', { text: 'Hello' }))[0], 200);
  const [, goals] = await call('/goals', 'POST', { groupId: book.id, authorId: 'yuki', titles: ['Read a book'], year: 2026, category: 'Fun' });
  const goalId = goals.goals.at(-1).id;
  const [, posted] = await call('/checkins', 'POST', { groupId: book.id, goalId, title: 'Chapter one', photo: 'data:image/png;base64,' + png });
  const checkin = posted.checkins.at(-1);
  const [leftStatus, left] = await call(path + '/leave', 'POST', { memberId: 'yuki' });
  assert.equal(leftStatus, 200);
  assert.deepEqual(left.groups.find((group) => group.id === book.id), book);
  assert.ok(!left.goals.some((goal) => goal.id === goalId));
  assert.ok(!left.checkins.some((item) => item.id === checkin.id));
  assert.deepEqual(left.checkins.find((item) => item.id === example.id), example);
  assert.equal((await fetch(url + checkin.photoUrl)).status, 404);
});

test('Feed data and photos follow membership and visibility, including after a settings change', async (t) => {
  const { call, url } = await setup(t);
  const [, created] = await call('/groups', 'POST', { name: 'Invite only' });
  const group = created.groups.at(-1);
  assert.equal(group.visibility, 'private');
  const [, posted] = await call('/checkins', 'POST', { groupId: group.id, title: 'Private update', photo: 'data:image/png;base64,' + png });
  const checkin = posted.checkins.at(-1);
  const [, before] = await call('/state', 'GET', undefined, 'kenji');
  assert.ok(!before.groups.some((item) => [group.id, 'college'].includes(item.id)));
  assert.ok(!before.goals.some((item) => item.groupId === 'college'));
  assert.ok(!before.checkins.some((item) => [group.id, 'college'].includes(item.groupId)));
  assert.ok(before.checkins.some((item) => item.groupId === 'book-club'));
  assert.equal((await fetch(`${url}${checkin.photoUrl}?as=kenji`)).status, 404);
  assert.equal((await call(`/groups/${group.id}`, 'PATCH', { name: group.name, visibility: 'friends' }))[0], 400);
  assert.equal((await call(`/groups/${group.id}`, 'PATCH', { name: group.name, visibility: 'public' }))[0], 200);
  const [, after] = await call('/state', 'GET', undefined, 'kenji');
  assert.ok(after.checkins.some((item) => item.id === checkin.id));
  assert.equal((await fetch(`${url}${checkin.photoUrl}?as=kenji`)).status, 200);
});

test('Migrating an existing notebook keeps legacy content and adds discoverable examples only once', async (t) => {
  const original = seed();
  const ids = ['college', 'runners', 'tokyo'];
  const legacy = {
    members: original.members,
    groups: original.groups.filter((group) => ids.includes(group.id)).map(({ visibility, ...group }) => group),
    goals: original.goals.filter((item) => ids.includes(item.groupId)),
    checkins: original.checkins.filter((item) => ids.includes(item.groupId)),
  };
  const { call, file } = await setup(t, legacy);
  const [, migrated] = await call('/state');
  assert.ok(migrated.groups.filter((group) => ids.includes(group.id)).every((group) => group.visibility === 'private'));
  assert.deepEqual(migrated.goals.slice(0, legacy.goals.length), legacy.goals);
  assert.deepEqual(migrated.checkins.slice(0, legacy.checkins.length), legacy.checkins);
  assert.equal(migrated.groups.filter((group) => group.visibility === 'public').length, 2);
  const [, reopened] = await (await setup(t, JSON.parse(await readFile(file, 'utf8')))).call('/state');
  assert.deepEqual(reopened, migrated);
});

test('Check-ins persist with optional photos and goal links; cheers, comments, and author-controlled deletion update the feed', async (t) => {
  const { call, url, file } = await setup(t);
  const [, initial] = await call('/state');
  const input = { groupId: 'runners', authorId: 'yuki', goalId: 'seed-2', title: ' Sunrise 5K ', notes: ' Corri com amigos. ' };
  assert.equal((await call('/checkins', 'POST', { ...input, title: ' ' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, groupId: 'college' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, goalId: 'seed-13' }))[0], 400);
  assert.equal((await call('/checkins', 'POST', { ...input, authorId: 'maya' }, 'maya'))[0], 400);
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
  assert.equal((await call(path + '/comments', 'POST', { authorId: 'kenji', text: '' }, 'kenji'))[0], 400);
  assert.equal((await call(path + '/comments', 'POST', { authorId: 'maya', text: 'Great work!' }, 'maya'))[0], 403);
  assert.equal((await call(path + '/reactions', 'POST', { authorId: 'kenji', emoji: 'nope' }, 'kenji'))[0], 400);
  const [, commented] = await call(path + '/comments', 'POST', { authorId: 'kenji', text: ' Nice run! ' }, 'kenji');
  assert.deepEqual(commented.checkins.at(-1).comments.map(({ text, authorId }) => [text, authorId]), [['Nice run!', 'kenji']]);
  const [, cheered] = await call(path + '/reactions', 'POST', { authorId: 'sofia', emoji: '🎉' }, 'sofia');
  assert.equal(cheered.checkins.at(-1).reactions['🎉'], 1);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).checkins.filter((checkin) => cheered.groups.some((group) => group.id === checkin.groupId)), cheered.checkins);
  assert.equal((await call(path, 'DELETE', { authorId: 'sofia' }, 'sofia'))[0], 403);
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
  const [, removed] = await call('/groups/college/members/yuki', 'DELETE', undefined, 'maya');
  assert.equal(removed.checkins.some((checkin) => checkin.groupId === 'college' && (checkin.authorId === 'yuki' || checkin.comments.some((c) => c.authorId === 'yuki'))), false);
  assert.equal((await fetch(url + item.photoUrl)).status, 404);
  const [, deleted] = await call('/groups/college', 'DELETE', undefined, 'maya');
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
