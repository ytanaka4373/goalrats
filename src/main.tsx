import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, BookOpen, CalendarDays, Check, ChevronDown, Circle, Clock3, Compass, Ellipsis, Flag, LayoutGrid, NotebookPen, Plus, Settings2, Sparkles, Target, Trophy, Users, X } from 'lucide-react';
import { ActivitySummary, CheckinFeed, CheckinForm, Leaderboard } from './activity';
import { Avatar, AvatarStack, Dialog, GroupIcon, Reactions, RolloverDialog, StatusSelect } from './components';
import { GoalForm, GroupForm, ManageGroup } from './forms';
import { categories, completion, hasRolloverCopy, statuses, yearOptions, type Cheer, type Goal, type Group, type Mutation, type State, type Status } from './model';
import { readView, storeView, viewUrl, yearFor, type GroupTab, type View } from './navigation';
import { Walkthrough } from './walkthrough';
import './style.css';

async function request(path: string, method = 'GET', body?: object): Promise<State> {
  const response = await fetch(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Please try again.');
  return result;
}

type Modal = { kind: 'add' | 'group' | 'member' | 'manage' } | { kind: 'edit' | 'delete'; goal: Goal } | { kind: 'checkin'; group: Group; goal?: Goal };
const groupTabs = [
  { id: 'goals', label: 'Goals', Icon: NotebookPen },
  { id: 'checkins', label: 'Check-ins', Icon: Activity },
  { id: 'leaderboard', label: 'Leaderboard', Icon: Trophy },
] as const;

function App() {
  const [state, setState] = useState<State>();
  const [loadingError, setLoadingError] = useState('');
  const [error, setError] = useState('');
  const [view, setView] = useState(readView);
  const { active, location, year, tab } = view;
  const [groupFilter, setGroupFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modal, setModal] = useState<Modal>();
  const [walk, setWalk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rollover, setRollover] = useState<{ goal: Goal; status: Status }>();
  const [toast, setToast] = useState<{ text: string; year?: number }>();
  const nav = useRef<HTMLDivElement>(null);

  const load = () => {
    setLoadingError('');
    request('/state').then((result) => {
      const saved = readView();
      const found = result.groups.some((group) => group.id === saved.location);
      const next = { ...saved,
        location: found ? saved.location : 'home',
        tab: found ? saved.tab : 'goals' as const,
        active: result.members.some((member) => member.id === saved.active) ? saved.active : 'yuki',
      };
      storeView(next, 'replace');
      setView(next);
      setState(result);
    }).catch(() => setLoadingError('Could not open Wishbook. Please try again.'));
  };
  useEffect(load, []);
  useEffect(() => {
    const onPop = () => {
      const next = readView();
      setView(next);
      storeView(next, 'none');
      resetFilters();
      setModal(undefined);
      setWalk(false);
      setRollover(undefined);
      setToast(undefined);
    };
    const closeMenus = (event: PointerEvent) => {
      for (const menu of document.querySelectorAll('.card-menu[open]')) {
        if (!menu.contains(event.target as Node)) menu.removeAttribute('open');
      }
    };
    window.addEventListener('popstate', onPop);
    document.addEventListener('pointerdown', closeMenus);
    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('pointerdown', closeMenus);
    };
  }, []);
  useEffect(() => {
    const rail = nav.current;
    const tab = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (tab && rail && rail.scrollWidth > rail.clientWidth) {
      const left = tab.getBoundingClientRect().left - rail.getBoundingClientRect().left + rail.scrollLeft;
      rail.scrollLeft = left - (rail.clientWidth - tab.offsetWidth) / 2;
    }
  }, [location, Boolean(state)]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), toast.year ? 12000 : 4300);
    return () => window.clearTimeout(timer);
  }, [toast]);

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

  function resetFilters() {
    setGroupFilter('');
    setMemberFilter('');
    setStatusFilter('');
    setCategoryFilter('');
    setError('');
  }
  function changeView(next: View) {
    storeView(next, 'push');
    setView(next);
  }
  function navigate(next: string, nextActive = active) {
    if (location !== next || active !== nextActive) {
      const available = state?.goals.filter((goal) => next === 'home' ? goal.authorId === nextActive : goal.groupId === next).map((goal) => goal.year);
      changeView({ location: next, active: nextActive, year: location === next ? year : yearFor(next, available), tab: 'goals' });
      setToast(undefined);
    }
    resetFilters();
  }
  function changeTab(next: GroupTab) {
    changeView({ ...view, tab: next });
  }
  const setYear = (next: number) => changeView({ ...view, year: next });
  const goalSaved = (count: number, savedYear: number, edited: boolean) =>
    setToast({ text: edited ? 'Goal saved.' : count === 1 ? 'Goal added.' : `${count} goals added.`, year: year && year !== savedYear ? savedYear : undefined });

  if (!state) return <main className="loading"><NotebookPen size={40} /><h1>Wishbook</h1><p>{loadingError || 'Opening your notebook…'}</p>{loadingError && <button className="button primary" onClick={load}>Try again</button>}</main>;
  const current = state.members.find((member) => member.id === active) ?? state.members[0];
  const group = state.groups.find((item) => item.id === location);
  const members = state.members.filter((member) => group?.memberIds.includes(member.id));
  const myGroups = state.groups.filter((item) => item.memberIds.includes(active));
  const groupCheckins = group ? state.checkins.filter((item) => item.groupId === group.id) : [];
  const groupGoals = group ? state.goals.filter((item) => item.groupId === group.id) : [];
  const myCheckins = (group ? groupCheckins : state.checkins).filter((item) => item.authorId === active);
  const matching = state.goals.filter((goal) => (group ? goal.groupId === group.id : goal.authorId === active) && (!year || year === goal.year));
  const filtered = matching.filter((goal) => (!groupFilter || goal.groupId === groupFilter) &&
    (!memberFilter || goal.authorId === memberFilter) && (!statusFilter || goal.status === statusFilter) && (!categoryFilter || goal.category === categoryFilter));
  const achieved = filtered.filter((goal) => goal.status === 'achieved').length;
  const progress = filtered.filter((goal) => goal.status === 'in_progress').length;
  const percent = completion(filtered.length, achieved);
  const years = yearOptions(state, ...(year ? [year] : []));
  const renderCard = (goal: Goal) => {
    const goalGroup = state.groups.find((item) => item.id === goal.groupId)!;
    return <GoalCard key={goal.id} goal={goal} group={goalGroup} showGroup={!group} busy={busy}
    onCheckin={goal.authorId === active && goalGroup.memberIds.includes(active) ? () => setModal({ kind: 'checkin', group: goalGroup, goal }) : undefined}
    onStatus={(status) => {
      if (status !== 'rolled_over' && hasRolloverCopy(goal, state.goals)) setRollover({ goal, status });
      else void action(`/goals/${goal.id}`, 'PATCH', { status });
    }}
    onReaction={(emoji) => void action(`/goals/${goal.id}/reactions`, 'POST', { emoji })}
    onEdit={() => setModal({ kind: 'edit', goal })} onDelete={() => { setError(''); setModal({ kind: 'delete', goal }); }} />;
  };

  return <>
    <div className="app-shell" inert={walk}>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate('home')}><span className="brand-icon"><BookOpen size={23} /></span><span><strong>Wishbook<span className="brand-dot">.</span></strong><small>GOALS WITH FRIENDS</small></span></button>
        <nav aria-label="Notebook navigation">
          <div className="nav-label">YOUR NOTEBOOK</div>
          <div className="nav-rail" ref={nav}>
          <button className={`nav-item ${!group ? 'active' : ''}`} aria-current={!group ? 'page' : undefined} onClick={() => navigate('home')}><NotebookPen size={18} /> My Goals</button>
          <div className="nav-label group-label">FRIEND GROUPS</div>
          {state.groups.map((item) => <button key={item.id} className={`nav-item ${group?.id === item.id ? 'active' : ''}`} aria-current={group?.id === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><GroupIcon icon={item.emoji} />{item.name}</button>)}
          </div>
          <button className="nav-item new-group" aria-label="New Group" onClick={() => setModal({ kind: 'group' })}><Plus size={17} /><span>New Group</span></button>
        </nav>
        <div className="sidebar-note"><Sparkles size={18} /><p>Small wishes,<br /> good company.</p></div>
      </aside>
      <main className="main">
        <header className="topbar">
          <p>{group ? <Users size={16} /> : <BookOpen size={16} />} <span>{group ? 'Friend Groups' : 'Your notebook'}</span><span className="crumb-separator">/</span><strong>{group?.name ?? 'My Goals'}</strong></p>
          <label className="switcher"><span>Acting as</span><Avatar member={current} /><strong>{current.name}</strong><ChevronDown size={14} /><select id="acting-as" name="as" aria-label="Acting as" value={active} onChange={(e) => navigate('home', e.target.value)}>{state.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
        </header>
        <div className="page">
          <section className={`hero ${group ? 'group-hero' : ''}`}>
            <div className="hero-copy">
              <p className="eyebrow">{group ? <><GroupIcon icon={group.emoji} /> FRIEND GROUP</> : <><span className="eyebrow-line" /> YOUR PERSONAL NOTEBOOK</>}</p>
              <h1>{group?.name ?? 'My Goals'}<span>.</span></h1>
              <p>{group ? group.description || 'A shared notebook for your friend group.' : 'All the little (and big) things you’re working toward, across every friend group.'}</p>
              {group && <div className="group-people"><AvatarStack members={members} /><span>{members.length} {members.length === 1 ? 'friend' : 'friends'}</span><button className="button outline small" onClick={() => setModal({ kind: 'member' })}><Plus size={15} /> Add Member</button><button className="button outline small" onClick={() => setModal({ kind: 'manage' })}><Settings2 size={15} /> Manage group</button></div>}
              <ActivitySummary checkins={myCheckins} />
            </div>
            <div className="hero-actions">
              {group && tab === 'goals' && <button className="button outline walk-button" onClick={() => setWalk(true)}><Sparkles size={16} /> Start Year-End Walkthrough</button>}
              {group && tab !== 'checkins' && <button className="button outline" disabled={!group.memberIds.includes(active)} onClick={() => setModal({ kind: 'checkin', group })}><Activity size={17} /> Log Check-in</button>}
              {(!group || tab === 'goals') && <button className="button primary" onClick={() => setModal({ kind: 'add' })} disabled={!group && !myGroups.length}><Plus size={19} /> Add Goal</button>}
            </div>
          </section>
          {!group && <section className="stats" aria-label="Goal summary">
            <Stat icon={Target} label="Total goals" value={String(filtered.length)} tone="terracotta" />
            <Stat icon={Check} label="Achieved" value={String(achieved)} tone="sage" />
            <Stat icon={Clock3} label="In progress" value={String(progress)} tone="amber" />
            <Stat icon={Flag} label="Completion" value={`${percent}%`} tone="indigo" />
          </section>}
          {group && <nav className="group-tabs" aria-label="Group sections">{groupTabs.map(({ id, label, Icon }) => <a key={id} href={viewUrl({ ...view, tab: id }).href} aria-current={tab === id ? 'page' : undefined} onClick={(e) => {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            changeTab(id);
          }}><Icon size={17} /> {label}</a>)}</nav>}
          {group && tab === 'checkins' && <CheckinFeed key={group.id} checkins={groupCheckins} members={members} goals={groupGoals} active={active} mutate={mutate} onLog={() => setModal({ kind: 'checkin', group })} />}
          {group && tab === 'leaderboard' && <Leaderboard members={members} goals={groupGoals} checkins={groupCheckins} />}
          {(!group || tab === 'goals') && <section className="goals-section" aria-label={group ? 'Group goals' : 'Your goals'}>
            <div className="section-heading"><div><h2>{group ? 'The goal sheets' : 'Your goal list'}</h2><p>{group ? 'A little piece of paper for everyone’s plans.' : 'One small step at a time.'}</p></div><span className="section-count">{filtered.length} {filtered.length === 1 ? 'goal' : 'goals'}</span></div>
            <div className="filters">
              <label><CalendarDays size={16} /><select id="year-filter" name="year" aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((item) => <option key={item}>{item}</option>)}{!group && <option value={0}>All years</option>}</select><ChevronDown size={13} /></label>
              <label>{group ? <Users size={16} /> : <LayoutGrid size={16} />}
                {group ? <select id="member-filter" name="member" aria-label="Member" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)}><option value="">All members</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
                  : <select id="group-filter" name="group" aria-label="Group" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}><option value="">All groups</option>{myGroups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}<ChevronDown size={13} />
              </label>
              <label><Circle size={15} /><select id="status-filter" name="status" aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([item, label]) => <option key={item} value={item}>{label}</option>)}</select><ChevronDown size={13} /></label>
              <label><Compass size={16} /><select id="category-filter" name="category" aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={13} /></label>
            </div>
            {error && modal?.kind !== 'delete' && <p role="alert" className="error">{error}</p>}
            {filtered.length === 0 && <div className="empty"><BookOpen size={28} /><h3>No goals on this page yet.</h3><p>Try a different filter, or write something new.</p>{(group || myGroups.length > 0) && <button className="button outline" onClick={() => setModal({ kind: 'add' })}><Plus size={17} /> Add a goal</button>}</div>}
            {!group ? <div className="goal-grid">{filtered.map(renderCard)}</div>
              : <div className="member-sheets">{members.map((member) => {
                const goals = filtered.filter((item) => item.authorId === member.id);
                return goals.length > 0 && <section className="member-sheet notebook" key={member.id}><header><Avatar member={member} /><h3 className="handwritten">Metas {year} — {member.name}</h3><span>{goals.length} {goals.length === 1 ? 'goal' : 'goals'}</span></header><div className="goal-grid">{goals.map(renderCard)}</div></section>;
              })}</div>}
          </section>}
          <footer>Made for wishes worth sharing.<Sparkles size={14} /></footer>
        </div>
      </main>
    </div>
    {(modal?.kind === 'add' || modal?.kind === 'edit') && <GoalForm active={active} state={state} group={group} year={year || 2026} goal={modal.kind === 'edit' ? modal.goal : undefined} mutate={mutate} onSaved={goalSaved} onClose={() => setModal(undefined)} />}
    {(modal?.kind === 'group' || modal?.kind === 'member') && <GroupForm state={state} active={active} group={modal.kind === 'member' ? group : undefined} mutate={mutate} onCreated={navigate} onClose={() => setModal(undefined)} />}
    {modal?.kind === 'delete' && <Dialog title="Delete this goal?" onClose={() => { setError(''); setModal(undefined); }}>
      <p>“{modal.goal.title}” will be removed from the notebook.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button className="button outline" onClick={() => { setError(''); setModal(undefined); }}>Cancel</button><button className="button primary" disabled={busy} onClick={async () => { if (await action(`/goals/${modal.goal.id}`, 'DELETE')) setModal(undefined); }}>Delete goal</button></div>
    </Dialog>}
    {modal?.kind === 'manage' && group && <ManageGroup group={group} state={state} mutate={mutate} onClose={() => setModal(undefined)} onDeleted={() => navigate('home')} />}
    {modal?.kind === 'checkin' && <CheckinForm group={modal.group} active={active} goals={state.goals.filter((item) => item.groupId === modal.group.id && item.authorId === active)} goal={modal.goal}
      mutate={mutate} onClose={() => setModal(undefined)} onSaved={() => {
        const target = modal.group.id;
        resetFilters();
        changeView({ ...view, location: target, year: location === target ? year : yearFor(target, state.goals.filter((item) => item.groupId === target).map((item) => item.year)), tab: 'checkins' });
        setModal(undefined);
        setToast({ text: 'Check-in posted.' });
      }} />}
    {rollover && <RolloverDialog saving={busy} onClose={() => setRollover(undefined)} onChoose={async (decision) => {
      const { goal, status } = rollover;
      await action(`/goals/${goal.id}`, 'PATCH', { status, undoRollover: decision });
      setRollover(undefined);
    }} />}
    {walk && group && <Walkthrough group={group} year={year} members={members} goals={matching} allGoals={state.goals} mutate={mutate} onClose={() => setWalk(false)} onAddGoal={() => { setWalk(false); setModal({ kind: 'add' }); }} onNextYear={() => { setYear(year + 1); setWalk(false); }} />}
    <div className="toast-region" aria-live="polite">{toast && !walk && <div className="toast"><Check size={18} /><span>{toast.text}</span>
      {toast.year && <button className="button outline small" onClick={() => { setYear(toast.year!); resetFilters(); setToast(undefined); }}>View {toast.year}</button>}
      <button className="icon-button" aria-label="Dismiss confirmation" onClick={() => setToast(undefined)}><X size={17} /></button></div>}</div>
  </>;
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Target; label: string; value: string; tone: string }) {
  return <div className="stat"><span className={`stat-icon ${tone}`}><Icon size={21} /></span><div><span>{label}</span><strong>{value}</strong></div></div>;
}

function GoalCard({ goal, group, showGroup, busy, onEdit, onDelete, onStatus, onReaction, onCheckin }: {
  goal: Goal; group: Group; showGroup: boolean; busy: boolean; onEdit: () => void; onDelete: () => void;
  onStatus: (status: Status) => void; onReaction: (emoji: Cheer) => void; onCheckin?: () => void;
}) {
  return <article className={`goal-card category-${goal.category.toLowerCase()}`}>
    <div className="card-top"><div className="card-labels">{showGroup && <span className="card-group"><GroupIcon icon={group.emoji} size={14} /> {group.name} · {goal.year}</span>}<span className="category-tag">{goal.category}</span></div>
      <details className="card-menu"><summary className="icon-button" aria-label={`Actions for ${goal.title}`}><Ellipsis size={21} /></summary><div><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onEdit(); }}>Edit goal</button><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onDelete(); }}>Delete goal</button></div></details>
    </div>
    <h3>{goal.title}</h3>
    {goal.notes && <p className="goal-notes">{goal.notes}</p>}
    <div className="card-bottom"><StatusSelect status={goal.status} title={goal.title} disabled={busy} onChange={onStatus} />
      <Reactions item={goal} disabled={busy} onReaction={onReaction} />
    </div>
    {onCheckin && <button className="goal-checkin" disabled={busy} onClick={onCheckin}><Activity size={15} /> Check in</button>}
  </article>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
