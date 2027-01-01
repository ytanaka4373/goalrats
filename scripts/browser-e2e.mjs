import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createApp } from '../server/index.mjs';

const port = Number(process.env.E2E_PORT || 3010);
const base = `http://127.0.0.1:${port}/`;
const outputs = resolve(process.env.E2E_OUTPUT || 'data/browser-e2e');
const mobile = process.argv.includes('--mobile');
await mkdir(outputs, { recursive: true });
const destination = await mkdtemp(resolve(outputs, mobile ? 'mobile-' : 'desktop-'));
const work = await mkdtemp(resolve(tmpdir(), 'goalrats-browser-'));
const photo = resolve(work, 'proof.png');
await writeFile(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64'));
delete process.env.APP_BASE_URL;
process.env.ALLOW_PREVIEW_AUTH = 'true';
const server = createApp(resolve(work, 'state.json')).listen(port, '127.0.0.1');
await once(server, 'listening');
const existingCdp = process.env.E2E_CDP;
const chrome = !existingCdp && spawn(process.env.CHROME_BIN || 'google-chrome', ['--headless', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check',
  '--no-proxy-server', '--remote-debugging-port=0', `--user-data-dir=${work}/chrome`, 'about:blank'], { stdio: 'ignore' });
let ws;
let closeTab;
let browserError;
if (chrome) chrome.on('error', (error) => { browserError = error; });

async function until(check, description) {
  for (let i = 0; i < 100; i++) {
    if (browserError) throw browserError;
    const result = await check();
    if (result) return result;
    await pause(70);
  }
  throw Error(`Not observed: ${description}`);
}

try {
  const debug = !existingCdp && await until(() => readFile(resolve(work, 'chrome/DevToolsActivePort'), 'utf8').catch(() => null), 'Chrome debugging port');
  const cdp = existingCdp || `http://127.0.0.1:${debug.split('\n')[0]}`;
  const tab = await fetch(cdp + '/json/new?about:blank', { method: 'PUT' }).then((response) => response.json());
  closeTab = () => fetch(cdp + '/json/close/' + tab.id);
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  const pending = new Map();
  const errors = [];
  let id = 0;
  ws.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === 'Runtime.exceptionThrown') errors.push(reply.params.exceptionDetails.text);
    if (!pending.has(reply.id)) return;
    const { resolve: done, reject } = pending.get(reply.id);
    pending.delete(reply.id);
    if (reply.error) reject(Error(reply.error.message)); else done(reply.result);
  });
  await new Promise((done, reject) => {
    ws.addEventListener('open', done, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  function send(method, params = {}) {
    return new Promise((done, reject) => {
      pending.set(++id, { resolve: done, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    return reply.result.value;
  }
  const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const named = (text, selector = 'button') => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.textContent.trim() === ${JSON.stringify(text)})`;
  const observe = async (expression) => {
    try { return await until(() => evaluate(`Boolean(${expression})`).catch(() => false), expression); }
    catch (error) {
      const context = await evaluate('({ url: location.href, page: document.body?.innerText.slice(0, 160), ready: document.readyState })').catch(() => null);
      throw new Error(`${error.message}\nBrowser state: ${JSON.stringify(context)}; exceptions: ${errors.join(', ')}`, { cause: error });
    }
  };
  const click = async (target) => {
    await observe(`(${target}) && !(${target}).disabled`);
    await evaluate(`(${target}).click()`);
  };
  const fill = async (selector, value) => {
    await observe(q(selector));
    await evaluate(`(() => { const field = ${q(selector)}; field.focus(); field.select(); })()`);
    await send('Input.insertText', { text: value });
  };
  const select = async (element, value) => {
    await observe(element);
    await evaluate(`(() => { const field = ${element}; field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  };
  let captures = 0;
  const capture = async (name) => {
    await evaluate('document.fonts.ready.then(() => true)');
    assert.equal(await evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth'), false);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(destination, `screen-${String(++captures).padStart(2, '0')}-${name}.png`), Buffer.from(data, 'base64'));
  };
  const account = async () => evaluate("fetch('/api/auth/me').then(r => r.json()).then(result => result.user?.id)");
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: mobile ? 390 : 1366, height: mobile ? 760 : 900, deviceScaleFactor: 1, mobile });
  const navigation = await send('Page.navigate', { url: base });
  assert.ok(!navigation.isDownload);
  assert.equal(navigation.errorText, undefined);
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: destination });
  const openEmail = () => click(named('Sign in'));
  const alert = (text) => observe(`${q('dialog [role="alert"]')}?.textContent.includes(${JSON.stringify(text)})`);
  const email = 'browser@example.test';
  const password = 'browser-test-password';
  const submit = async (value) => {
    await fill('dialog input[type="email"]', email);
    await fill('dialog input[type="password"]', value);
    await click(q('dialog .dialog-actions button'));
  };
  await openEmail();
  await click(named('Create account', 'dialog [role="group"] button'));
  await fill('dialog input[autocomplete="name"]', 'Browser Friend');
  await submit(password);
  await observe(`${q('.account-pill')}?.title === 'Browser Friend'`);
  const user = await account();
  assert.ok(user);
  await send('Page.reload', { ignoreCache: true });
  await observe(`${q('.account-pill')}?.title === 'Browser Friend'`);
  assert.equal(await account(), user);
  await click(named('Sign out'));
  await observe(named('Sign in'));
  assert.equal(await account(), undefined);
  await openEmail();
  await submit('wrong-browser-password');
  await alert('Incorrect email or password');
  await submit(password);
  await observe(`${q('.account-pill')}?.title === 'Browser Friend'`);
  assert.equal(await account(), user);
  console.log('Password sign-up, wrong password, full reload, sign-out, sign-back-in: OK');

  await click(named('New Group'));
  await fill('#group-name', 'Chrome Goal Crew');
  await click(named('Create group', 'dialog button'));
  await observe(named('Chrome Goal Crew', 'h1'));
  await click(named('Add Goal'));
  await click(named('Use OKR template', 'dialog button'));
  const objective = 'Build a steady running habit';
  const result = 'Complete 12 timed runs by October'.padEnd(144 - objective.length - 3, 'x');
  await fill('#goal-objective', objective);
  await fill('#goal-key-result', result + 'x');
  await observe(`${q('.title-counter')}?.textContent === '145 / 144' && ${named('Add goal', 'dialog button')}?.disabled`);
  await fill('#goal-key-result', result);
  await observe(`${q('.title-counter')}?.textContent === '144 / 144' && ${q('#goal-title-status .measurable')}`);
  await capture('okr-limit');
  const goalRoot = (await send('DOM.getDocument')).root;
  const goalInput = await send('DOM.querySelector', { nodeId: goalRoot.nodeId, selector: 'dialog input[aria-label="Goal photo"]' });
  assert.ok(goalInput.nodeId);
  await send('DOM.setFileInputFiles', { nodeId: goalInput.nodeId, files: [photo] });
  await observe(q('dialog img[alt="Goal photo preview"]'));
  await click(named('Add goal', 'dialog button'));
  await observe(`${q('.goal-card .goal-photo')}?.naturalWidth > 0`);
  await capture('goal-photo');
  await observe(q('.goal-card .card-menu summary'));
  await click(q('.goal-card .card-menu summary'));
  await click(named('Edit goal'));
  const revised = 'Build a steady running habit — Run 15 times by November';
  await fill('#goal-title', revised);
  await click(named('Save changes', 'dialog button'));
  await observe(`${q('.goal-card')}?.textContent.includes(${JSON.stringify(revised)})`);
  await click(named('Social Feed'));
  const join = q('.discover-grid button[aria-label^="Join "]');
  await observe(join);
  const group = await evaluate(`${join}.getAttribute('aria-label').slice(5)`);
  await click(join);
  await observe(named(group, '.nav-rail button'));
  await click(named('Chrome Goal Crew', '.nav-rail button'));
  await click(named('Log Check-in', '.hero-actions button'));
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#checkin-photo' });
  assert.ok(nodeId);
  await send('DOM.setFileInputFiles', { nodeId, files: [photo] });
  await fill('#checkin-title', 'First photo check-in');
  await click(named('Post check-in', 'dialog button'));
  await observe('!document.querySelector("dialog[open]")');
  await click(named('Check-ins', '.group-tabs a'));
  await observe(`document.body.textContent.includes('First photo check-in') && [...document.querySelectorAll('img')].some(img => img.getAttribute('src')?.includes('/uploads/') && img.naturalWidth > 0)`);
  await capture('photo-checkin');
  console.log('Group creation/joining, 144/145-character OKR create/edit, uploaded check-in photo: OK');

  await click(named('Annual Recap'));
  const canvas = q('dialog canvas');
  await observe(`${canvas}?.ariaLabel.includes('Longest streak')`);
  assert.equal(await evaluate('document.querySelectorAll(".share-indicators button").length'), 5);
  const download = async (height, suffix) => {
    await click(named('Download PNG', 'dialog button'));
    const file = await until(async () => (await readdir(destination)).find((item) => item.startsWith('goalrats-') && item.endsWith(suffix)), suffix);
    const data = await readFile(resolve(destination, file));
    assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(data.readUInt32BE(16), 1080);
    assert.equal(data.readUInt32BE(20), height);
  };
  assert.equal(await evaluate(`${q('.share-actions a')}.hostname`), 'www.canva.com');
  await evaluate(`${q('.share-actions a')}.addEventListener('click', event => event.preventDefault(), { once: true })`);
  await click(q('.share-actions a'));
  await capture('annual-story');
  await download(1920, '-story.png');
  await select(q('.share-controls select'), 'post');
  await observe(`${canvas}.height === 1080`);
  await capture('annual-post');
  await download(1080, '-post.png');
  console.log('Annual Recap: five sections, Canva link, downloaded PNGs 1080×1920 and 1080×1080');

  await click(q('dialog button[aria-label="Close dialog"]'));
  await click(named('My Goals', '.nav-rail button'));
  const crew = 'section.dashboard-group[aria-label="Chrome Goal Crew"]';
  const other = `section.dashboard-group[aria-label=${JSON.stringify(group)}]`;
  await observe(q(crew));
  await observe(`${q(other)}?.textContent.includes('No goals yet.')`);
  await click(q(`${crew} button[aria-label^="Add goal to"]`));
  const groupInput = (name) => `[...document.querySelectorAll('.goal-group-picker label')].find(label => label.textContent.trim() === ${JSON.stringify(name)})?.querySelector('input')`;
  await observe(`${groupInput('Chrome Goal Crew')}?.checked && !${groupInput(group)}?.checked`);
  await click(groupInput(group));
  await capture('multi-group-picker');
  const shared = 'Read 12 new books by December';
  await fill('#goal-title', shared);
  await click(named('Add goal', 'dialog button'));
  const card = (container, title) => `[...document.querySelectorAll(${JSON.stringify(container + ' .goal-card')})].find(card => card.querySelector('h3').textContent === ${JSON.stringify(title)})`;
  const firstCopy = card(crew, shared);
  const secondCopy = card(other, shared);
  await observe(`${firstCopy}?.querySelector('.goal-group-badges')?.textContent.includes(${JSON.stringify(group)}) && ${secondCopy}?.textContent.includes('Also in:')`);
  if (mobile) await evaluate(`${q(other)}.scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await capture('my-goals-by-group');
  await click(named('All goals', '.dashboard-toggle button'));
  const unified = card('.goals-section', shared);
  await observe(`${unified}?.querySelectorAll('.goal-group-badge').length === 2`);
  assert.equal(await evaluate(`[...document.querySelectorAll('.goals-section .goal-card h3')].filter(el => el.textContent === ${JSON.stringify(shared)}).length`), 1);
  await select(`${unified}?.querySelector('select[name="goal-status"]')`, 'achieved');
  await observe(`${unified}?.querySelector('select[name="goal-status"]').value === 'achieved' && ${unified}?.classList.contains('goal-achieved')`);
  if (mobile) await evaluate(`${unified}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await capture('my-goals-all');
  await click(`${unified}.querySelector('.card-menu summary')`);
  await click(`${unified}.querySelector('.card-menu[open] button')`);
  const revisedShared = 'Read 15 new books by December';
  await fill('#goal-title', revisedShared);
  await click(named('Save changes', 'dialog button'));
  await observe(`${card('.goals-section', revisedShared)}?.querySelectorAll('.goal-group-badge').length === 2`);
  await click(named('By group', '.dashboard-toggle button'));
  for (const container of [crew, other]) {
    await observe(`${card(container, revisedShared)}?.classList.contains('goal-achieved')`);
    await observe(`${q(container + ' .dashboard-progress')}?.textContent.startsWith('1 /')`);
  }
  const filter = `[...document.querySelectorAll('.dashboard-filters button')].find(button => button.textContent.includes(${JSON.stringify(group)}))`;
  await click(filter);
  await observe(`!${q(crew)} && ${q(other)} && ${filter}.getAttribute('aria-pressed') === 'true'`);
  await click(q(`${other} button[aria-label^="Open "]`));
  await observe(named(group, 'h1'));
  await observe(`${card('.goals-section', revisedShared)}?.classList.contains('goal-achieved')`);
  console.log('My Goals: group layout, filter, empty group, multi-group creation, unified badges, synced edit and status; no browser exceptions');

  await click(named('New Group'));
  await fill('#group-name', 'Copied Goals Crew');
  const sourcePicker = q('dialog label select:has(option[value=""])');
  const crewValue = await evaluate(`[...${sourcePicker}.options].find(option => option.textContent.startsWith('Chrome Goal Crew (')).value`);
  await select(sourcePicker, crewValue);
  const pickGoal = (title) => `[...document.querySelectorAll('.goal-copy-picker label')].find(label => label.textContent.trim().startsWith(${JSON.stringify(title)}))?.querySelector('input')`;
  await click(pickGoal(revisedShared));
  await capture('copy-goals-on-create');
  await click(named('Create group', 'dialog button'));
  await observe(named('Copied Goals Crew', 'h1'));
  await observe(`${card('.goals-section', revised)}?.querySelector('.goal-photo')?.naturalWidth > 0 && !${card('.goals-section', revisedShared)}`);
  await click(named('Copy from group'));
  await observe(named('Copy from group', 'dialog h2'));
  await select(sourcePicker, crewValue);
  await capture('copy-goals-existing-group');
  await click(named('Copy goals', 'dialog button'));
  await observe(`${card('.goals-section', revisedShared)}?.classList.contains('goal-achieved')`);
  assert.equal(await evaluate("document.querySelectorAll('.goals-section .goal-card').length"), 2);
  await click(named(group, '.nav-rail button'));
  await observe(named(group, 'h1'));
  console.log('Goal import: selected goal and photo on creation, remaining goal into existing group, no duplicates');

  await click(named('Check-in', '.nav-rail button'));
  await observe(`new URLSearchParams(location.search).get('view') === 'checkin' && ${named('Check-in', 'h1')}`);
  await send('Page.reload', { ignoreCache: true });
  await observe(named('Check-in', '.nav-rail [aria-current="page"]'));
  const effortRow = (title) => `[...document.querySelectorAll('.effort-row')].find(row => row.querySelector('h3').textContent === ${JSON.stringify(title)})`;
  await observe(`document.querySelectorAll('.effort-row').length === 2 && ${effortRow(revised)}?.textContent.includes('Chrome Goal Crew · Copied Goals Crew')`);
  await click(named(revised, '.quick-chips button'));
  await click(named(revisedShared, '.quick-chips button'));
  await click(named('Custom', '.quick-tools button'));
  await fill('form.quick-log input[name=effortMinutes]', '25');
  await fill('form.quick-log input[name=notes]', 'Ran before breakfast');
  const quickRoot = (await send('DOM.getDocument')).root;
  const quickPhoto = await send('DOM.querySelector', { nodeId: quickRoot.nodeId, selector: 'form.quick-log input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId: quickPhoto.nodeId, files: [photo] });
  await observe(q('.quick-log [aria-label="Remove attached photo"]'));
  await observe(`document.querySelectorAll('.quick-chips [aria-pressed=true]').length === 2 && ${q('.quick-destination')}?.textContent.includes('Copied Goals Crew')`);
  if (mobile) await evaluate(`${q('.quick-log')}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await capture('quick-checkin-composer');
  await click(named('Check in', '.quick-log button'));
  await observe(`${effortRow(revised)}?.textContent.includes('1× · 25m') && ${effortRow(revisedShared)}?.textContent.includes('1× · 25m') && ${q('.effort-summary')}?.textContent.includes('Minutes logged25')`);
  await click(`${effortRow(revised)}?.querySelector('.effort-add')`);
  await observe(`${effortRow(revised)}?.textContent.includes('2× · 25m')`);
  await click(named('15m', '.quick-tools button'));
  await click(named('Check in', '.quick-log button'));
  await observe(`${q('.effort-summary')}?.textContent.includes('Minutes logged40') && ${effortRow(revised)}?.textContent.includes('2× · 25m')`);
  if (mobile) await evaluate(`${q('.effort-summary')}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await capture('goal-effort-summary');
  for (const destination of ['Chrome Goal Crew', 'Copied Goals Crew']) {
    await click(named(destination, '.nav-rail button'));
    await click(named('Check-ins', '.group-tabs a'));
    await observe(`[...document.querySelectorAll('.feed-card')].filter(card => card.textContent.includes('Ran before breakfast') && card.textContent.includes('25 min') && card.querySelector('.feed-photo')?.naturalWidth > 0).length === 1`);
  }
  await click(named(group, '.nav-rail button'));
  await observe(named(group, 'h1'));
  console.log('Check-in tab: URL reload, deduplicated goals, multi-goal posting with photo, +1, general check-in, and one post per group');

  await click(named('Start Year-End Walkthrough'));
  await click(named('Begin Walkthrough'));
  await click(named('Exit', '.walkthrough button'));
  await observe('!document.querySelector(".walkthrough")');
  assert.equal(await evaluate(`Boolean(${named('Admin')})`), false);
  await send('Page.navigate', { url: base + '?view=admin' });
  await observe(`${q('.metrics [role="alert"]')}?.textContent === 'Admin access required.'`);
  assert.equal(await evaluate(`fetch('/api/admin/metrics', { headers: { 'X-Wishbook-Member': 'yuki' } }).then(res => res.status)`), 403);
  await capture('admin-forbidden');
  await click(named('Sign out'));
  await click(named('Admin'));
  await observe(`${q('.metrics-chart')} && [...document.querySelectorAll('.metrics-chart meter')].some(bar => bar.value > 0)`);
  await capture('admin-metrics');
  await click(named('Refresh', '.metrics button'));
  await click(named('Download CSV', '.metrics button'));
  const csv = await until(async () => (await readdir(destination)).find((item) => item.startsWith('goalrats-metrics-') && item.endsWith('.csv')), 'metrics CSV');
  const exported = await readFile(resolve(destination, csv), 'utf8');
  for (const label of ['Annual Recap opens', 'Story PNG downloads', 'Post PNG downloads', 'Open in Canva clicks', 'Year-End Walkthrough starts', 'Photo check-ins posted']) {
    assert.ok(exported.includes(`"Feature events","${label}","${label === 'Photo check-ins posted' ? 2 : 1}"`), label);
  }
  assert.ok(exported.includes('"Chrome Goal Crew"'));
  await click(named('Reset analytics', '.metrics button'));
  await observe(named('Reset analytics?', 'dialog h2'));
  await capture('confirm-analytics-reset');
  await click(named('Cancel', 'dialog button'));
  const readEvents = () => evaluate("fetch('/api/admin/metrics', { headers: { 'X-Wishbook-Member': 'yuki' } }).then(res => res.json()).then(data => data.events)");
  assert.equal((await readEvents()).canvaClicks, 1);
  await click(named('Reset analytics', '.metrics button'));
  await click(named('Reset counters', 'dialog button'));
  await observe(named('Feature counters reset.', '.metrics [role="status"]'));
  assert.ok(Object.values(await readEvents()).every((value) => value === 0));
  await capture('analytics-reset');
  console.log('Admin metrics: non-admin UI and API 403, preview access, live chart, refresh, feature counts, CSV export and confirmed reset OK');

  await send('Browser.grantPermissions', { origin: new URL(base).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await click(named('Sign in'));
  await submit(password);
  await observe(`${q('.account-pill')}?.title === 'Browser Friend'`);
  await click(named('Chrome Goal Crew', '.nav-rail button'));
  await click(named('Invite'));
  await click(named('Copy invite link', 'dialog button'));
  await observe(named('Link copied!', 'dialog [role="status"]'));
  const readLink = () => evaluate(q('.invite-panel input') + '.value');
  const oldLink = await readLink();
  assert.ok(await evaluate('navigator.clipboard.readText().then(text => text === ' + q('.invite-panel input') + '.value)'));
  await click(named('Reset link', 'dialog button'));
  await click(named('Reset invite link', 'dialog button'));
  await observe(named('New link ready. The old link no longer works.', 'dialog [role="status"]'));
  const nextLink = await readLink();
  assert.ok(nextLink !== oldLink);
  await click(q('dialog button[aria-label="Close dialog"]'));
  await click(named('Sign out'));
  await observe(named('Sign in'));
  await send('Page.navigate', { url: oldLink });
  await observe(named('This invite link is no longer valid.', 'dialog [role="alert"]'));
  await send('Page.navigate', { url: nextLink });
  await observe(named('Join “Chrome Goal Crew”', 'dialog h2'));
  assert.equal(await evaluate(`Boolean(${q('dialog .invite-cover')})`), false);
  await capture('private-invite-preview');
  await click(named('Sign in or create account to join', 'dialog button'));
  await click(named('Create account', 'dialog [role="group"] button'));
  await fill('dialog input[autocomplete="name"]', 'Browser Invite Friend');
  await fill('dialog input[type="email"]', 'invite-browser@example.test');
  await fill('dialog input[type="password"]', password);
  await click(q('dialog .dialog-actions button'));
  await observe(`${named('Chrome Goal Crew', 'h1')} && !new URLSearchParams(location.search).has('invite') && !document.querySelector('dialog[open]')`);
  assert.equal(await evaluate(q('.account-pill') + '?.title'), 'Browser Invite Friend');
  await capture('invite-joined-group');
  await send('Page.navigate', { url: nextLink });
  await click(named('Open group', 'dialog button'));
  await observe(`${named('Chrome Goal Crew', 'h1')} && !new URLSearchParams(location.search).has('invite')`);
  assert.deepEqual(errors, []);
  console.log('Group invites: clipboard, owner reset, revoked link, private preview, signup auto-join, and signed-in open');
  console.log(`Chrome ${mobile ? 'mobile' : 'desktop'} evidence: ${destination}`);
} finally {
  ws?.close();
  await closeTab?.().catch(() => {});
  if (chrome && chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, 'exit');
    chrome.kill();
    await exited;
  }
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await rm(work, { recursive: true, force: true, maxRetries: 3 });
}
