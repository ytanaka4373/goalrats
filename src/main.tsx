import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, CalendarDays, Check, ChevronDown, Circle, Clock3, Compass, Ellipsis, Flag, LayoutGrid, NotebookPen, Plus, Sparkles, Target, Users } from 'lucide-react';
import { Avatar, AvatarStack, Dialog, StatusSelect } from './components';
import { GoalForm, GroupForm } from './forms';
import { categories, cheers, completion, statuses, yearOptions, type Goal, type Group, type Mutation, type State, type Status } from './model';
import { Walkthrough } from './walkthrough';
import './style.css';

async function request(path: string, method = 'GET', body?: object): Promise<State> {
  const response = await fetch(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Please try again.');
  return result;
}

type Modal = { kind: 'add' | 'group' | 'member' } | { kind: 'edit' | 'delete'; goal: Goal };

function App() {
  const [state, setState] = useState<State>();
  const [loadingError, setLoadingError] = useState('');
  const [error, setError] = useState('');
  const [active, setActive] = useState('yuki');
  const [location, setLocation] = useState('home');
  const [year, setYear] = useState(2026);
  const [groupFilter, setGroupFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modal, setModal] = useState<Modal>();
  const [walk, setWalk] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => { setLoadingError(''); request('/state').then(setState).catch(() => setLoadingError('Could not open Wishbook. Please try again.')); };
  useEffect(load, []);

  const mutate: Mutation = async (path, method, body) => {
    const result = await request(path, method, body);
    setState(result);
    return result;
  };

  async function action(path: string, method: string, body?: object) {
    setBusy(true);
    setError('');
    try { await mutate(path, method, body); return true; }
    catch (err) { setError((err as Error).message); return false; }
    finally { setBusy(false); }
  }

  function navigate(next: string) {
    setLocation(next);
    if (next !== 'home' && !year) setYear(2026);
    setGroupFilter('');
    setMemberFilter('');
    setStatusFilter('');
    setCategoryFilter('');
    setError('');
  }

  if (!state) return <main className="loading"><NotebookPen size={40} /><h1>Wishbook</h1><p>{loadingError || 'Opening your notebook…'}</p>{loadingError && <button className="button primary" onClick={load}>Try again</button>}</main>;
  const current = state.members.find((member) => member.id === active) ?? state.members[0];
  const group = state.groups.find((item) => item.id === location);
  const members = state.members.filter((member) => group?.memberIds.includes(member.id));
  const myGroups = state.groups.filter((item) => item.memberIds.includes(active));
  const matching = state.goals.filter((goal) => (group ? goal.groupId === group.id : goal.authorId === active) && (!year || year === goal.year));
  const filtered = matching.filter((goal) => (!groupFilter || goal.groupId === groupFilter) &&
    (!memberFilter || goal.authorId === memberFilter) && (!statusFilter || goal.status === statusFilter) && (!categoryFilter || goal.category === categoryFilter));
  const achieved = filtered.filter((goal) => goal.status === 'achieved').length;
  const progress = filtered.filter((goal) => goal.status === 'in_progress').length;
  const percent = completion(filtered.length, achieved);
  const years = yearOptions(state, ...(year ? [year] : []));
  const renderCard = (goal: Goal) => <GoalCard key={goal.id} goal={goal} group={state.groups.find((item) => item.id === goal.groupId)!} showGroup={!group} busy={busy}
    onStatus={(status) => void action(`/goals/${goal.id}`, 'PATCH', { status })}
    onReaction={(emoji) => void action(`/goals/${goal.id}/reactions`, 'POST', { emoji })}
    onEdit={() => setModal({ kind: 'edit', goal })} onDelete={() => { setError(''); setModal({ kind: 'delete', goal }); }} />;

  return <>
    <div className="app-shell" inert={walk}>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate('home')}><span className="brand-icon"><BookOpen size={23} /></span><span><strong>Wishbook<span className="brand-dot">.</span></strong><small>GOALS WITH FRIENDS</small></span></button>
        <nav aria-label="Notebook navigation">
          <div className="nav-label">YOUR NOTEBOOK</div>
          <button className={`nav-item ${!group ? 'active' : ''}`} aria-current={!group ? 'page' : undefined} onClick={() => navigate('home')}><NotebookPen size={18} /> My Goals</button>
          <div className="nav-label group-label">FRIEND GROUPS</div>
          {state.groups.map((item) => <button key={item.id} className={`nav-item ${group?.id === item.id ? 'active' : ''}`} aria-current={group?.id === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><span className="nav-emoji" aria-hidden="true">{item.emoji}</span>{item.name}</button>)}
          <button className="nav-item new-group" onClick={() => setModal({ kind: 'group' })}><Plus size={17} /> New Group</button>
        </nav>
        <div className="sidebar-note"><Sparkles size={18} /><p>Small wishes,<br /> good company.</p></div>
      </aside>
      <main className="main">
        <header className="topbar">
          <p>{group ? <Users size={16} /> : <BookOpen size={16} />} <span>{group ? 'Friend Groups' : 'Your notebook'}</span><span className="crumb-separator">/</span><strong>{group?.name ?? 'My Goals'}</strong></p>
          <label className="switcher"><span>Acting as</span><Avatar member={current} /><strong>{current.name}</strong><ChevronDown size={14} /><select aria-label="Acting as" value={active} onChange={(e) => { setActive(e.target.value); navigate('home'); }}>{state.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
        </header>
        <div className="page">
          <section className={`hero ${group ? 'group-hero' : ''}`}>
            <div className="hero-copy">
              <p className="eyebrow">{group ? <><span>{group.emoji}</span> FRIEND GROUP</> : <><span className="eyebrow-line" /> YOUR PERSONAL NOTEBOOK</>}</p>
              <h1>{group?.name ?? 'My Goals'}<span>.</span></h1>
              <p>{group ? group.description || 'A shared notebook for your friend group.' : 'All the little (and big) things you’re working toward, across every friend group.'}</p>
              {group && <div className="group-people"><AvatarStack members={members} /><span>{members.length} {members.length === 1 ? 'friend' : 'friends'}</span><button className="button outline small" onClick={() => setModal({ kind: 'member' })}><Plus size={15} /> Add Member</button></div>}
            </div>
            <div className="hero-actions">
              {group && <button className="button outline walk-button" onClick={() => setWalk(true)}><Sparkles size={16} /> Start Year-End Walkthrough</button>}
              <button className="button primary" onClick={() => setModal({ kind: 'add' })} disabled={!group && !myGroups.length}><Plus size={19} /> Add Goal</button>
            </div>
          </section>
          {!group && <section className="stats" aria-label="Goal summary">
            <Stat icon={Target} label="Total goals" value={String(filtered.length)} tone="terracotta" />
            <Stat icon={Check} label="Achieved" value={String(achieved)} tone="sage" />
            <Stat icon={Clock3} label="In progress" value={String(progress)} tone="amber" />
            <Stat icon={Flag} label="Completion" value={`${percent}%`} tone="indigo" />
          </section>}
          <section className="goals-section" aria-label={group ? 'Group goals' : 'Your goals'}>
            <div className="section-heading"><div><h2>{group ? 'The goal sheets' : 'Your goal list'}</h2><p>{group ? 'A little piece of paper for everyone’s plans.' : 'One small step at a time.'}</p></div><span className="section-count">{filtered.length} {filtered.length === 1 ? 'goal' : 'goals'}</span></div>
            <div className="filters">
              <label><CalendarDays size={16} /><select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((item) => <option key={item}>{item}</option>)}{!group && <option value={0}>All years</option>}</select><ChevronDown size={13} /></label>
              <label>{group ? <Users size={16} /> : <LayoutGrid size={16} />}
                {group ? <select aria-label="Member" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)}><option value="">All members</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
                  : <select aria-label="Group" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}><option value="">All groups</option>{myGroups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}<ChevronDown size={13} />
              </label>
              <label><Circle size={15} /><select aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([item, label]) => <option key={item} value={item}>{label}</option>)}</select><ChevronDown size={13} /></label>
              <label><Compass size={16} /><select aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={13} /></label>
            </div>
            {error && modal?.kind !== 'delete' && <p role="alert" className="error">{error}</p>}
            {filtered.length === 0 && <div className="empty"><BookOpen size={28} /><h3>No goals on this page yet.</h3><p>Try a different filter, or write something new.</p>{(group || myGroups.length > 0) && <button className="button outline" onClick={() => setModal({ kind: 'add' })}><Plus size={17} /> Add a goal</button>}</div>}
            {!group ? <div className="goal-grid">{filtered.map(renderCard)}</div>
              : <div className="member-sheets">{members.map((member) => {
                const goals = filtered.filter((item) => item.authorId === member.id);
                return goals.length > 0 && <section className="member-sheet notebook" key={member.id}><header><Avatar member={member} /><h3 className="handwritten">Metas {year} — {member.name}</h3><span>{goals.length} {goals.length === 1 ? 'goal' : 'goals'}</span></header><div className="goal-grid">{goals.map(renderCard)}</div></section>;
              })}</div>}
          </section>
          <footer>Made for wishes worth sharing.<span>✦</span></footer>
        </div>
      </main>
    </div>
    {(modal?.kind === 'add' || modal?.kind === 'edit') && <GoalForm active={active} state={state} group={group} year={year || 2026} goal={modal.kind === 'edit' ? modal.goal : undefined} mutate={mutate} onClose={() => setModal(undefined)} />}
    {(modal?.kind === 'group' || modal?.kind === 'member') && <GroupForm state={state} active={active} group={modal.kind === 'member' ? group : undefined} mutate={mutate} onCreated={navigate} onClose={() => setModal(undefined)} />}
    {modal?.kind === 'delete' && <Dialog title="Delete this goal?" onClose={() => { setError(''); setModal(undefined); }}>
      <p>“{modal.goal.title}” will be removed from the notebook.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button className="button outline" onClick={() => { setError(''); setModal(undefined); }}>Cancel</button><button className="button primary" disabled={busy} onClick={async () => { if (await action(`/goals/${modal.goal.id}`, 'DELETE')) setModal(undefined); }}>Delete goal</button></div>
    </Dialog>}
    {walk && group && <Walkthrough group={group} year={year} members={members} goals={matching} mutate={mutate} onClose={() => setWalk(false)} onNextYear={() => { setYear(year + 1); setWalk(false); }} />}
  </>;
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Target; label: string; value: string; tone: string }) {
  return <div className="stat"><span className={`stat-icon ${tone}`}><Icon size={21} /></span><div><span>{label}</span><strong>{value}</strong></div></div>;
}

function GoalCard({ goal, group, showGroup, busy, onEdit, onDelete, onStatus, onReaction }: {
  goal: Goal; group: Group; showGroup: boolean; busy: boolean; onEdit: () => void; onDelete: () => void;
  onStatus: (status: Status) => void; onReaction: (emoji: typeof cheers[number]) => void;
}) {
  return <article className={`goal-card category-${goal.category.toLowerCase()}`}>
    <div className="card-top"><div className="card-labels">{showGroup && <span className="card-group"><span aria-hidden="true">{group.emoji}</span> {group.name} · {goal.year}</span>}<span className="category-tag">{goal.category}</span></div>
      <details className="card-menu"><summary className="icon-button" aria-label={`Actions for ${goal.title}`}><Ellipsis size={21} /></summary><div><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onEdit(); }}>Edit goal</button><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onDelete(); }}>Delete goal</button></div></details>
    </div>
    <h3>{goal.title}</h3>
    {goal.notes && <p className="goal-notes">{goal.notes}</p>}
    <div className="card-bottom"><StatusSelect status={goal.status} title={goal.title} disabled={busy} onChange={onStatus} />
      <div className="reactions" aria-label="Cheer for this goal">{cheers.map((emoji) => <button key={emoji} disabled={busy} aria-label={`${emoji} Cheer for ${goal.title} (${goal.reactions[emoji]})`} onClick={() => onReaction(emoji)}>{emoji}{goal.reactions[emoji] > 0 && <span>{goal.reactions[emoji]}</span>}</button>)}</div>
    </div>
  </article>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
