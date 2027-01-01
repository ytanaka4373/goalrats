export type GroupTab = 'goals' | 'checkins' | 'leaderboard';
export type View = { location: string; active: string; year: number; tab: GroupTab };
const defaults: View = { location: 'home', active: 'yuki', year: 2026, tab: 'goals' };
const key = 'wishbook:view';
const yearKey = (location: string) => `wishbook:year:${location}`;
const standaloneViews = ['feed', 'checkin', 'admin'];

export function readInvite() {
  return new URLSearchParams(window.location.search).get('invite');
}

export function inviteUrl(code: string) {
  const url = new URL('/', window.location.origin);
  url.searchParams.set('invite', code);
  return url.href;
}

export function clearInvite() {
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState(window.history.state, '', url);
}

function read(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function write(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* URLs work without storage. */ }
}

function parseYear(value: string | null, location: string) {
  if (value === 'all' && location === 'home') return 0;
  const year = value === null ? NaN : Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 9999 ? year : null;
}

export function yearFor(location: string, available: number[] = []) {
  return parseYear(read(yearKey(location)), location) ?? (location === 'home' ? 0 : available.includes(2026) || !available.length ? 2026 : Math.min(...available));
}

export function readView(): View {
  const query = new URLSearchParams(window.location.search);
  const explicit = ['view', 'group', 'as', 'year', 'tab'].some((part) => query.has(part));
  const source = explicit ? query : new URLSearchParams(read(key) ?? '');
  const mode = source.get('view');
  const location = mode && standaloneViews.includes(mode) ? mode : source.get('group') || defaults.location;
  const tab = source.get('tab');
  return { location, active: source.get('as') || defaults.active, year: parseYear(source.get('year'), location) ?? (location === 'home' ? 0 : defaults.year),
    tab: location !== 'home' && !standaloneViews.includes(location) && (tab === 'checkins' || tab === 'leaderboard') ? tab : 'goals' };
}

function viewParams(view: View) {
  const saved = new URLSearchParams();
  if (standaloneViews.includes(view.location)) saved.set('view', view.location);
  else saved.set('group', view.location);
  saved.set('as', view.active);
  saved.set('year', view.year === 0 ? 'all' : String(view.year));
  if (view.location !== 'home' && !standaloneViews.includes(view.location)) saved.set('tab', view.tab);
  return saved;
}

export function viewUrl(view: View) {
  const url = new URL(window.location.href);
  const saved = viewParams(view);
  for (const key of ['view', 'group', 'tab']) if (!saved.has(key)) url.searchParams.delete(key);
  saved.forEach((value, key) => url.searchParams.set(key, value));
  return url;
}

export function storeView(view: View, mode: 'push' | 'replace' | 'none') {
  const url = viewUrl(view);
  if (url.href !== window.location.href && mode !== 'none') {
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }
  write(key, viewParams(view).toString());
  write(yearKey(view.location), view.year === 0 ? 'all' : String(view.year));
}
