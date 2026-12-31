export type View = { location: string; active: string; year: number };
const defaults: View = { location: 'home', active: 'yuki', year: 2026 };
const key = 'wishbook:view';
const yearKey = (location: string) => `wishbook:year:${location}`;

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
  return parseYear(read(yearKey(location)), location) ?? (available.includes(2026) || !available.length ? 2026 : Math.min(...available));
}

export function readView(): View {
  const query = new URLSearchParams(window.location.search);
  const explicit = ['group', 'as', 'year'].some((part) => query.has(part));
  const source = explicit ? query : new URLSearchParams(read(key) ?? '');
  const location = source.get('group') || defaults.location;
  return { location, active: source.get('as') || defaults.active, year: parseYear(source.get('year'), location) ?? defaults.year };
}

export function storeView(view: View, mode: 'push' | 'replace' | 'none') {
  const url = new URL(window.location.href);
  const saved = new URLSearchParams();
  saved.set('group', view.location);
  saved.set('as', view.active);
  saved.set('year', view.year === 0 ? 'all' : String(view.year));
  saved.forEach((value, key) => url.searchParams.set(key, value));
  if (url.href !== window.location.href && mode !== 'none') {
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }
  write(key, saved.toString());
  write(yearKey(view.location), saved.get('year')!);
}
