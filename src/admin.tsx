import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Dialog } from './components';
import { sessionHeaders } from './session';
import './admin.css';

type Metrics = {
  generatedAt: string;
  users: { members: number; registered: number; verifiedEmail: number; recentSignups: number; dau: number; wau: number; mau: number; withStreaks: number; averageStreak: number; top: { name: string; actions: number }[] };
  groups: { total: number; public: number; private: number; activePublic: number; activePrivate: number; averageMembers: number;
    rows: { name: string; visibility: string; members: number; goals: number; completion: number; checkins: number }[] };
  goals: { total: number; completion: number; shared: number; statuses: Record<string, number>; categories: Record<string, number> };
  engagement: { checkins: number; photoCheckins: number; photoRate: number; cheers: number; comments: number; walkthroughNotes: number; recapMoments: number; profilePhotos: number; groupPhotos: number };
  events: Record<string, number>;
  trend: { day: string; goals: number; checkins: number; signups: number }[];
};

const eventLabels: Record<string, string> = {
  quickListSaves: 'Quick List saves', photoCheckins: 'Photo check-ins posted', profilePhotoUploads: 'Profile photo uploads',
  groupPhotoUploads: 'Group photo uploads', annualRecapOpens: 'Annual Recap opens', storyDownloads: 'Story PNG downloads',
  postDownloads: 'Post PNG downloads', canvaClicks: 'Open in Canva clicks', walkthroughRuns: 'Year-End Walkthrough starts',
};
const statusLabels: Record<string, string> = { not_started: 'Not started', in_progress: 'In progress', achieved: 'Achieved', rolled_over: 'Rolled over' };
const series = [['goals', 'Goals'], ['checkins', 'Check-ins'], ['signups', 'Sign-ups']] as const;
type Row = [string, string | number];

function values(data: Metrics) {
  const { users, groups, goals, engagement } = data;
  const kpis: Row[] = [
    ['Active today (DAU)', users.dau], ['Active 7d (WAU)', users.wau], ['Active 30d (MAU)', users.mau],
    ['Registered users', users.registered], ['Sign-ups (7d)', users.recentSignups], ['Average streak (days)', users.averageStreak],
    ['Groups', groups.total], ['Goal completion', `${goals.completion}%`], ['Check-ins', engagement.checkins],
  ];
  const engagementRows: Row[] = [
    ['Members', users.members], ['Verified email accounts', users.verifiedEmail], ['Users with a streak', users.withStreaks],
    ['Public groups', groups.public], ['Private groups', groups.private], ['Active public groups (30d)', groups.activePublic],
    ['Active private groups (30d)', groups.activePrivate], ['Avg. group members', groups.averageMembers], ['Goals', goals.total],
    ['Shared goals', goals.shared], ['Photo check-ins', `${engagement.photoCheckins} (${engagement.photoRate}%)`],
    ['Cheers', engagement.cheers], ['Comments', engagement.comments], ['Walkthrough notes', engagement.walkthroughNotes],
    ['Annual Recap moments', engagement.recapMoments], ['Members with profile photos', engagement.profilePhotos], ['Groups with cover photos', engagement.groupPhotos],
  ];
  const events: Row[] = Object.entries(data.events).map(([key, value]) => [eventLabels[key] ?? key, value]);
  const statuses: Row[] = Object.entries(goals.statuses).map(([key, value]) => [statusLabels[key] ?? key, value]);
  return { kpis, engagementRows, events, statuses, categories: Object.entries(goals.categories) };
}

function downloadCsv(data: Metrics) {
  const { kpis, engagementRows, events, statuses, categories } = values(data);
  const rows: (string | number)[][] = [
    ['Snapshot UTC', data.generatedAt], [], ['Section', 'Metric', 'Value'],
    ...Object.entries({ Overview: kpis, Engagement: engagementRows, 'Feature events': events, 'Goal status': statuses, 'Goal category': categories })
      .flatMap(([section, entries]) => entries.map(([label, value]) => [section, label, value])),
    [], ['Day UTC', 'Goals', 'Check-ins', 'Sign-ups'], ...data.trend.map((day) => [day.day, day.goals, day.checkins, day.signups]),
    [], ['Group', 'Visibility', 'Members', 'Goals', 'Achieved %', 'Check-ins'],
    ...data.groups.rows.map((group) => [group.name, group.visibility, group.members, group.goals, group.completion, group.checkins]),
    [], ['Most active members (30d)', 'Actions'], ...data.users.top.map((member) => [member.name, member.actions]),
  ];
  const cell = (value: string | number) => {
    const text = String(value);
    return '"' + (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
  };
  const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `goalrats-metrics-${data.generatedAt.slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Numbers({ rows }: { rows: Row[] }) {
  return <dl className="metrics-numbers">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function AdminMetrics({ active }: { active: string }) {
  const [data, setData] = useState<Metrics>();
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetStatus, setResetStatus] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch('/api/admin/metrics', { headers: { ...sessionHeaders(), 'X-Wishbook-Member': active }, signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 403 ? 'Admin access required.' : 'Could not load metrics.');
        const result = await res.json();
        if (!controller.signal.aborted) setData(result);
      }).catch((problem: Error) => {
        if (!controller.signal.aborted) { setData(undefined); setError(problem.message); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, reload]);
  async function resetAnalytics() {
    setConfirmReset(false);
    setResetting(true);
    setError('');
    setResetStatus('');
    try {
      const res = await fetch('/api/admin/metrics/reset', { method: 'POST', headers: { ...sessionHeaders(), 'X-Wishbook-Member': active } });
      if (!res.ok) throw new Error(res.status === 403 ? 'Admin access required.' : 'Could not reset analytics. Try again.');
      setData(await res.json());
      setResetStatus('Feature counters reset.');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setResetting(false);
    }
  }
  const stats = data && values(data);
  const peak = data ? Math.max(1, ...data.trend.flatMap((day) => series.map(([key]) => day[key]))) : 1;
  return <section className="metrics" aria-labelledby="metrics-title">
    <header className="metrics-header"><h1 id="metrics-title">Admin Metrics</h1>
      <div className="metrics-actions">
        <button className="button outline small" disabled={loading || resetting} onClick={() => { setResetStatus(''); setReload((value) => value + 1); }}><RefreshCw size={16} /> Refresh</button>
        <button className="button primary small" disabled={!data || loading || resetting} onClick={() => data && downloadCsv(data)}><Download size={16} /> Download CSV</button>
        <button className="button outline small" disabled={!data || loading || resetting} onClick={() => setConfirmReset(true)}>Reset analytics</button>
      </div>
    </header>
    {error && <p className="error" role="alert">{error}</p>}
    {resetting && <p role="status">Resetting feature counters…</p>}
    {resetStatus && <p role="status">{resetStatus}</p>}
    {confirmReset && <Dialog title="Reset analytics?" onClose={() => setConfirmReset(false)}>
      <p>This clears feature counters. Accounts, groups, goals, check-ins, and photos stay unchanged.</p>
      <div className="dialog-actions">
        <button className="button outline" onClick={() => setConfirmReset(false)}>Cancel</button>
        <button className="button primary" onClick={() => void resetAnalytics()}>Reset counters</button>
      </div>
    </Dialog>}
    {loading && !data && <p role="status">Loading metrics…</p>}
    {data && stats && <>
      <Numbers rows={stats.kpis} />
      <p className="metrics-note">Active users and groups are based on goals created, check-ins, and comments. Days use UTC.</p>
      <section className="metrics-panel notebook">
        <h2>Last 7 days</h2>
        <div className="metrics-legend">{series.map(([key, label]) => <span className={key} key={key}>{label}</span>)}</div>
        <div className="metrics-chart">
          {data.trend.map((day) => <div key={day.day} className="metrics-day" aria-label={`${day.day}: ${day.goals} goals, ${day.checkins} check-ins, ${day.signups} sign-ups`} role="img"
            title={`${day.day}: ${day.goals} goals, ${day.checkins} check-ins, ${day.signups} sign-ups`}>
            <div className="metrics-bars" aria-hidden="true">{series.map(([key]) => <meter className={key} key={key} min={0} max={peak} value={day[key]} />)}</div>
            <span>{day.day.slice(5)}</span>
          </div>)}
        </div>
      </section>
      <section className="metrics-panel notebook"><h2>Engagement</h2><Numbers rows={stats.engagementRows} /></section>
      <section className="metrics-panel notebook"><h2>Feature usage</h2><Numbers rows={stats.events} /></section>
      <section className="metrics-panel notebook"><h2>Goal statuses</h2><Numbers rows={stats.statuses} /></section>
      <section className="metrics-panel notebook"><h2>Goal categories</h2><Numbers rows={stats.categories} /></section>
      <section className="metrics-panel notebook"><h2>Most active members · 30 days</h2>
        {data.users.top.length ? <Numbers rows={data.users.top.map(({ name, actions }, index) => [`${index + 1}. ${name}`, actions])} /> : <p>No recent activity.</p>}
      </section>
      <section className="metrics-panel notebook"><h2>Group health</h2>
        {data.groups.rows.length ? <div className="metrics-table" tabIndex={0} role="region" aria-label="Group health table"><table>
          <thead><tr>{['Group', 'Visibility', 'Members', 'Goals', 'Achieved', 'Check-ins'].map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
          <tbody>{data.groups.rows.map((group, index) => <tr key={index}><th scope="row">{group.name}</th><td>{group.visibility}</td><td>{group.members}</td><td>{group.goals}</td><td>{group.completion}%</td><td>{group.checkins}</td></tr>)}</tbody>
        </table></div> : <p>No groups yet.</p>}
      </section>
    </>}
  </section>;
}
