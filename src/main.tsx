import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, BarChart3, BookOpen, CalendarDays, Camera, Check, ChevronDown, Circle, Clock3, Compass, Ellipsis, Flag, Newspaper, NotebookPen, Plus, Settings2, Share2, Sparkles, Target, Trophy, Users, X } from 'lucide-react';
import { ActivitySummary, CheckinFeed, CheckinForm, GoalCheckins, Leaderboard } from './activity';
import { activeStreak } from './activity-stats.mjs';
import { AdminMetrics } from './admin';
import { authRequest, ProfileDialog, SignInDialog, type Auth } from './auth';
import { Avatar, AvatarStack, Dialog, GoalPhoto, GroupPicture, Reactions, RolloverDialog, StatusSelect, VisibilityBadge } from './components';
import { CopyGoalsDialog, goalSources, GoalForm, GroupForm, ManageGroup } from './forms';
import { InviteJoin, InviteShare, type JoinedInvite } from './invites';
import { categories, completion, hasRolloverCopy, statuses, yearOptions, type Cheer, type Goal, type Group, type Mutation, type State, type Status } from './model';
import { clearInvite, readInvite, readView, storeView, viewUrl, yearFor, type GroupTab, type View } from './navigation';
import { PhotoActor } from './photos';
import { goalSheetSection, recapSections } from './recap-data.mjs';
import { goalClusters } from './shared-goals.mjs';
import { sessionHeaders } from './session';
import { ShareCard, UnexpectedMomentEditor } from './share-card';
import { Walkthrough } from './walkthrough';
import './style.css';
import './stickers.css';

async function request(active: string, path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<State> {
  const headers = { 'X-Wishbook-Member': active, ...sessionHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const response = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Please try again.');
  return result;
}

type Modal = { kind: 'group' | 'member' | 'manage' | 'pick-group' | 'profile' | 'share' | 'annual' } | { kind: 'add'; groupId?: string } | { kind: 'edit' | 'delete'; goal: Goal } | { kind: 'checkin'; group: Group; goal?: Goal } | { kind: 'copy' | 'invite'; group: Group };
const groupTabs = [
  { id: 'goals', label: 'Goals', Icon: NotebookPen },
  { id: 'checkins', label: 'Check-ins', Icon: Activity },
  { id: 'leaderboard', label: 'Leaderboard', Icon: Trophy },
] as const;

function App() {
  const [snapshot, setSnapshot] = useState<{ active: string; state: State }>();
  const [reload, setReload] = useState(0);
  const [loadingError, setLoadingError] = useState('');
  const [error, setError] = useState('');
  const [view, setView] = useState(readView);
  const [auth, setAuth] = useState<Auth>();
  const [authActor, setAuthActor] = useState('');
  const [signInOpen, setSignInOpen] = useState(false);
  const [invite, setInvite] = useState(readInvite);
  const [autoJoin, setAutoJoin] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [authError, setAuthError] = useState('');
  const { location, year, tab } = view;
  const active = auth?.user?.id ?? (auth?.previewAllowed === false ? '' : view.active);
  const state = snapshot?.active === active ? snapshot.state : undefined;
  const isFeed = location === 'feed';
  const isCheckin = location === 'checkin';
  const isAdminView = location === 'admin';
  const canAdmin = auth?.isAdmin && (Boolean(auth.user) || authActor === view.active);
  const activeRef = useRef(active);
  const [groupFilter, setGroupFilter] = useState('');
  const [dashboard, setDashboard] = useState<'grouped' | 'all'>('grouped');
  const [memberFilter, setMemberFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modal, setModal] = useState<Modal>();
  const [walk, setWalk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rollover, setRollover] = useState<{ goal: Goal; status: Status }>();
  const [toast, setToast] = useState<{ text: string; year?: number }>();
  const nav = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingError('');
    authRequest('me', 'GET', undefined, view.active).then((result) => {
      if (cancelled) return;
      activeRef.current = result.user?.id ?? (result.previewAllowed ? readView().active : '');
      setAuth(result);
      setAuthActor(view.active);
    }).catch(() => { if (!cancelled) setLoadingError('Could not load GoalRats.'); });
    return () => { cancelled = true; };
  }, [reload, view.active]);
  useEffect(() => {
    if (!auth) return;
    const controller = new AbortController();
    setLoadingError('');
    request(active, '/state', 'GET', undefined, controller.signal).then((result) => {
      if (controller.signal.aborted || activeRef.current !== active) return;
      const validActive = auth.user?.id ?? (auth.previewAllowed ? (result.members.some((member) => member.id === active && !member.signedInOnly) ? active : 'yuki') : '');
      setSnapshot({ active: validActive, state: result });
      if (validActive !== active) {
        activeRef.current = validActive;
        setView((previous) => ({ ...previous, active: validActive }));
      }
    }).catch(() => {
      if (!controller.signal.aborted) setLoadingError('Could not load GoalRats.');
    });
    return () => controller.abort();
  }, [active, auth, reload]);
  useEffect(() => storeView(view, 'replace'), [view]);
  useEffect(() => {
    const onPop = () => {
      const next = readView();
      activeRef.current = auth?.user?.id ?? (auth?.previewAllowed === false ? '' : next.active);
      setView(next);
      storeView(next, 'none');
      resetFilters();
      setModal(undefined);
      setSignInOpen(false);
      setInvite(readInvite());
      setAutoJoin(false);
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
  }, [auth?.user?.id]);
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
    const result = await request(active, path, method, body);
    if (activeRef.current === active) setSnapshot({ active, state: result });
    return result;
  };

  async function action(path: string, method: string, body?: object) {
    setBusy(true);
    setError('');
    try { await mutate(path, method, body); return true; }
    catch (err) { setError((err as Error).message); return false; }
    finally { setBusy(false); }
  }

  function trackEvent(event: 'annualRecapOpens' | 'storyDownloads' | 'postDownloads' | 'canvaClicks' | 'walkthroughRuns') {
    if (!active) return;
    void fetch('/api/events', { method: 'POST', keepalive: true,
      headers: { ...sessionHeaders(), 'X-Wishbook-Member': active, 'Content-Type': 'application/json' },
      body: JSON.stringify({ event }),
    }).catch(() => {});
  }

  function openAnnualRecap() {
    trackEvent('annualRecapOpens');
    setModal({ kind: 'annual' });
  }

  function resetFilters() {
    setGroupFilter('');
    setMemberFilter('');
    setStatusFilter('');
    setCategoryFilter('');
    setError('');
  }
  function changeView(next: View) {
    activeRef.current = auth?.user?.id ?? (auth?.previewAllowed === false ? '' : next.active);
    storeView(next, 'push');
    setView(next);
  }
  function navigate(next: string, nextActive = view.active, nextTab: GroupTab = 'goals') {
    if (location !== next || view.active !== nextActive || tab !== nextTab) {
      const available = state?.goals.filter((goal) => next === 'home' ? goal.authorId === (auth?.user?.id ?? nextActive) : goal.groupId === next).map((goal) => goal.year);
      changeView({ location: next, active: nextActive, year: location === next ? year : yearFor(next, available), tab: nextTab });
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
  async function join(group: Group) {
    if (!auth?.user && (!auth?.previewAllowed || group.accountOwned)) {
      setAuthError('');
      setSignInOpen(true);
      return;
    }
    if (await action(`/groups/${group.id}/join`, 'POST', { memberId: active })) setToast({ text: `Joined ${group.name}.` });
  }

  function switchSession(next: Auth) {
    activeRef.current = next.user?.id ?? (next.previewAllowed ? view.active : '');
    setSnapshot(undefined);
    setAuth(next);
    setAuthActor(view.active);
    const nextLocation = isCheckin ? 'checkin' : 'home';
    setView({ ...view, location: nextLocation, year: yearFor(nextLocation), tab: 'goals' });
    setModal(undefined);
    setSignInOpen(false);
    setAutoJoin(Boolean(invite && next.user));
    setWalk(false);
    setRollover(undefined);
    setToast(undefined);
    setAuthError('');
    resetFilters();
  }

  function dismissInvite() {
    clearInvite();
    setInvite(null);
    setAutoJoin(false);
  }

  function joinedInvite(result: JoinedInvite) {
    const { groupId, ...state } = result;
    if (!auth?.user || activeRef.current !== auth.user.id) return;
    dismissInvite();
    setSnapshot({ active: auth.user.id, state });
    const years = state.goals.filter((goal) => goal.groupId === groupId).map((goal) => goal.year);
    changeView({ location: groupId, active: view.active, year: yearFor(groupId, years), tab: 'goals' });
    resetFilters();
  }

  async function signOut() {
    setSigningOut(true);
    setAuthError('');
    try { switchSession(await authRequest('logout', 'POST', undefined, view.active)); }
    catch { setAuthError('Could not sign out. Try again.'); }
    finally { setSigningOut(false); }
  }

  if (!state || !auth) return <main className="loading"><NotebookPen size={40} /><h1>GoalRats</h1><p>{loadingError || 'Loading…'}</p>{loadingError && <button className="button primary" onClick={() => setReload(reload + 1)}>Try again</button>}</main>;
  const current = state.members.find((member) => member.id === active) ?? state.members[0];
  const group = state.groups.find((item) => item.id === location);
  const unavailable = !group && !isFeed && !isCheckin && !isAdminView && location !== 'home';
  const joined = Boolean(group?.memberIds.includes(active));
  const groupRolesEnforced = !auth.previewAllowed || Boolean(group?.accountOwned);
  const managesGroup = joined && (!groupRolesEnforced || group?.memberIds[0] === active);
  const members = state.members.filter((member) => group?.memberIds.includes(member.id));
  const myGroups = state.groups.filter((item) => item.memberIds.includes(active) && (!item.accountOwned || Boolean(auth.user)));
  const myGroupsById = new Map(myGroups.map((item) => [item.id, item]));
  const myGoals = state.goals.filter((goal) => goal.authorId === active && myGroupsById.has(goal.groupId));
  const copySources = group && joined && auth.user ? goalSources(state, active, group) : [];
  const clusters = goalClusters(myGoals);
  const clustersById = new Map(clusters.flatMap((copies) => copies.map((goal) => [goal.id, copies] as const)));
  const copiesOf = (goal: Goal) => clustersById.get(goal.id) ?? [goal];
  const newest = (copies: Goal[]) => copies.reduce((best, goal) => goal.updatedAt > best.updatedAt ? goal : best);
  const discover = state.groups.filter((item) => item.visibility === 'public' && !item.memberIds.includes(active));
  const groupCheckins = group ? state.checkins.filter((item) => item.groupId === group.id) : [];
  const groupGoals = group ? state.goals.filter((item) => item.groupId === group.id) : [];
  const myCheckins = (group ? groupCheckins : state.checkins).filter((item) => item.authorId === active);
  const matching = (group ? groupGoals : myGoals).filter((goal) => !year || year === goal.year);
  const visibleGroupFilter = myGroupsById.has(groupFilter) ? groupFilter : '';
  const filtered = matching.filter((goal) => (group || !visibleGroupFilter || goal.groupId === visibleGroupFilter) &&
    (!memberFilter || goal.authorId === memberFilter) && (!statusFilter || goal.status === statusFilter) && (!categoryFilter || goal.category === categoryFilter));
  const byGroup = (goals: Goal[]) => {
    const counts = new Map<string, Goal[]>();
    for (const goal of goals) {
      const items = counts.get(goal.groupId) ?? [];
      items.push(goal);
      counts.set(goal.groupId, items);
    }
    return counts;
  };
  const yearByGroup = byGroup(matching);
  const filteredByGroup = byGroup(filtered);
  const filteredIds = new Set(filtered.map(({ id }) => id));
  const unified = clusters.flatMap((copies) => {
    const visible = copies.filter((goal) => filteredIds.has(goal.id));
    return visible.length ? [newest(visible)] : [];
  });
  const shown = group || dashboard === 'grouped' ? filtered : unified;
  const achieved = shown.filter((goal) => goal.status === 'achieved').length;
  const progress = shown.filter((goal) => goal.status === 'in_progress').length;
  const percent = completion(shown.length, achieved);
  const years = yearOptions(state, ...(year ? [year] : []));
  const renderCard = (goal: Goal) => {
    const goalGroup = state.groups.find((item) => item.id === goal.groupId)!;
    const canReact = goalGroup.memberIds.includes(active);
    const canEdit = canReact && ((auth.previewAllowed && !goalGroup.accountOwned) || goal.authorId === active);
    const copies = copiesOf(goal);
    const badges = group ? [] : copies.filter((item) => dashboard === 'all' || item.id !== goal.id)
      .flatMap((item) => myGroupsById.get(item.groupId) ?? []);
    return <GoalCard key={goal.id} goal={goal} showYear={!group && !year} badges={badges} alsoIn={dashboard === 'grouped'}
      mixedStatus={!group && dashboard === 'all' && copies.some((item) => item.status !== goal.status)}
      busy={busy} canEdit={canEdit} canReact={canReact}
    onCheckin={goal.authorId === active && goalGroup.memberIds.includes(active) ? () => setModal({ kind: 'checkin', group: goalGroup, goal }) : undefined}
    onStatus={(status) => {
      if (status !== 'rolled_over' && hasRolloverCopy(copies, state.goals)) setRollover({ goal, status });
      else void action(`/goals/${goal.id}`, 'PATCH', { status });
    }}
    onReaction={(emoji) => void action(`/goals/${goal.id}/reactions`, 'POST', { emoji })}
    onEdit={() => setModal({ kind: 'edit', goal })} onDelete={() => { setError(''); setModal({ kind: 'delete', goal }); }} />;
  };

  return <PhotoActor.Provider value={auth.user || !auth.previewAllowed ? '' : active}>
    <div className="app-shell" inert={walk}>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate('home')}><span className="brand-icon"><img src="/canva/mascot.webp" alt="" width={43} height={43} /></span><strong>GoalRats</strong></button>
        <nav aria-label="Notebook navigation">
          <div className="nav-rail" ref={nav}>
          <button className={`nav-item ${location === 'home' ? 'active' : ''}`} aria-current={location === 'home' ? 'page' : undefined} onClick={() => navigate('home')}><NotebookPen size={18} /> My Goals</button>
          <button className={`nav-item ${isCheckin ? 'active' : ''}`} aria-current={isCheckin ? 'page' : undefined} onClick={() => navigate('checkin')}><Activity size={18} /> Check-in</button>
          <button className={`nav-item ${isFeed ? 'active' : ''}`} aria-current={isFeed ? 'page' : undefined} onClick={() => navigate('feed')}><Newspaper size={18} /> Social Feed</button>
          {canAdmin && <button className={`nav-item ${isAdminView ? 'active' : ''}`} aria-current={isAdminView ? 'page' : undefined} onClick={() => navigate('admin')}><BarChart3 size={18} /> Admin</button>}
          {myGroups.length > 0 && <div className="nav-label group-label">Your groups</div>}
          {myGroups.map((item) => <button key={item.id} className={`nav-item ${group?.id === item.id ? 'active' : ''}`} aria-current={group?.id === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><GroupPicture group={item} />{item.name}</button>)}
          </div>
          <button className="nav-item new-group" aria-label="New Group" onClick={() => active ? setModal({ kind: 'group' }) : setSignInOpen(true)}><Plus size={17} /><span>New Group</span></button>
        </nav>
      </aside>
      <main className="main">
        <header className="topbar">
          {isFeed && <strong className="feed-crumb">Social Feed</strong>}
          <div className="account-controls">{auth.user
            ? <><button className="account-pill" aria-label="Edit profile photo" title={auth.user.name} onClick={() => setModal({ kind: 'profile' })}><Avatar member={current} /><strong>{auth.user.name}</strong>{auth.user.preview && <small>Preview</small>}</button><button className="button outline" disabled={signingOut} onClick={() => void signOut()}>Sign out</button></>
            : <>{auth.previewAllowed && <><label className="switcher"><span>Acting as</span><Avatar member={current} /><strong>{current.name}</strong><ChevronDown size={14} /><select id="acting-as" name="as" aria-label="Acting as" value={active} onChange={(e) => navigate(isFeed || isCheckin ? location : 'home', e.target.value)}>{state.members.filter((member) => !member.signedInOnly).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label><button className="icon-button" aria-label="Edit profile photo" onClick={() => setModal({ kind: 'profile' })}><Camera size={17} /></button></>}<button className="button outline" onClick={() => { setAuthError(''); setSignInOpen(true); }}>Sign in</button></>}
          </div>
        </header>
        <div className="page">
          {error && modal?.kind !== 'delete' && <p role="alert" className="error">{error}</p>}
          {authError && <p role="alert" className="error">{authError}</p>}
          {unavailable ? <div className="empty"><BookOpen size={28} /><h1>Group unavailable</h1><button className="button outline" onClick={() => navigate('feed')}>Browse Social Feed</button></div>
          : isAdminView ? <AdminMetrics key={active} active={active} />
          : isCheckin ? <GoalCheckins key={active} goals={myGoals} groups={myGroups} checkins={myCheckins.filter((entry) => myGroupsById.has(entry.groupId))}
            active={active} mutate={mutate} onSaved={() => setToast({ text: 'Check-in posted.' })} onSignIn={() => setSignInOpen(true)} onGroup={() => navigate('feed')} />
          : isFeed ? <>
            <div className="feed-composer">
              <button className="button primary" disabled={!myGroups.length} onClick={() => setModal({ kind: 'pick-group' })}><Plus size={18} /> Log Check-in</button>
            </div>
            <section className="discover" aria-labelledby="discover-title">
              <div className="section-heading"><h2 id="discover-title">Discover Public Groups</h2></div>
              {discover.length ? <div className="discover-grid">{discover.map((item) => {
                const count = state.goals.filter((goal) => goal.groupId === item.id).length;
                return <article className="discover-card" key={item.id}>
                  <VisibilityBadge visibility={item.visibility} />
                  <h3><button className="discover-link" onClick={() => navigate(item.id)}><GroupPicture group={item} /> {item.name}</button></h3>
                  <p>{item.memberIds.length} {item.memberIds.length === 1 ? 'member' : 'members'} · {count} {count === 1 ? 'goal' : 'goals'}</p>
                  <button className="button outline small" disabled={busy} aria-label={`Join ${item.name}`} onClick={() => void join(item)}>Join</button>
                </article>;
              })}</div> : <p className="activity-hint">No new public groups.</p>}
            </section>
            <CheckinFeed key={active} checkins={state.checkins} members={state.members} goals={state.goals} active={active} mutate={mutate} onLog={() => setModal({ kind: 'pick-group' })} social={{
              groups: state.groups, busy,
              groupUrl: (item) => viewUrl({ ...view, location: item.id, tab: 'checkins', year: yearFor(item.id) }).href,
              onGroup: (item) => navigate(item.id, view.active, 'checkins'),
              onJoin: (item) => void join(item),
            }} />
          </> : <>
          <section className={`hero ${group ? 'group-hero' : ''}`}>
            <div className="hero-copy">
              <h1>{group?.imageUrl && <GroupPicture group={group} />}{group?.name ?? 'My Goals'}</h1>
              {group?.description && <p>{group.description}</p>}
              {group && <div className="group-people"><VisibilityBadge visibility={group.visibility} /><AvatarStack members={members} /><span>{members.length} {members.length === 1 ? 'friend' : 'friends'}</span>{managesGroup && <button className="button outline small" onClick={() => setModal({ kind: 'member' })}><Plus size={15} /> Add Member</button>}{joined && <button className="button outline small" onClick={() => setModal({ kind: 'manage' })}><Settings2 size={15} /> {managesGroup ? 'Manage group' : 'Membership'}</button>}</div>}
              {group && joined && auth.user && <button className="button outline small invite-button" onClick={() => setModal({ kind: 'invite', group })}><Users size={15} /> Invite</button>}
              {(!group || joined) && <ActivitySummary checkins={myCheckins} />}
            </div>
            <div className="hero-actions">
              {group && joined && tab === 'goals' && <button className="button outline walk-button" onClick={() => setWalk(true)}><Sparkles size={16} /> Start Year-End Walkthrough</button>}
              {group && joined && tab !== 'checkins' && <button className="button outline" onClick={() => setModal({ kind: 'checkin', group })}><Activity size={17} /> Log Check-in</button>}
              <button className="button outline share-button" onClick={() => setModal({ kind: 'share' })}><Share2 size={16} /> Share Card</button>
              {group && <button className="button outline recap-button" onClick={openAnnualRecap}><Trophy size={16} /> Annual Recap</button>}
              {group && tab === 'goals' && copySources.length > 0 && <button className="button outline" onClick={() => setModal({ kind: 'copy', group })}>Copy from group</button>}
              {(!group || (joined && tab === 'goals')) && <button className="button primary" onClick={() => setModal({ kind: 'add', groupId: group?.id || visibleGroupFilter })} disabled={!group && !myGroups.length}><Plus size={19} /> Add Goal</button>}
            </div>
          </section>
          {group && !joined && <section className="join-banner"><button className="button primary" disabled={busy} onClick={() => void join(group)}>{!active || (group.accountOwned && !auth.user) ? 'Sign in to join' : 'Join group'}</button></section>}
          {!group && <section className="stats" aria-label="Goal summary">
            <Stat icon={Target} label="Total goals" value={String(shown.length)} tone="terracotta" />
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
            <div className="section-heading">
              <span className="section-count">{shown.length} {shown.length === 1 ? 'goal' : 'goals'}</span>
              {!group && <div className="segmented dashboard-toggle" role="group" aria-label="Goal layout">
                <button aria-pressed={dashboard === 'grouped'} onClick={() => setDashboard('grouped')}>By group</button>
                <button aria-pressed={dashboard === 'all'} onClick={() => setDashboard('all')}>All goals</button>
              </div>}
            </div>
            {!group && myGroups.length > 0 && <div className="dashboard-filters" role="group" aria-label="Filter by group">
              <button className="dashboard-pill" aria-pressed={!visibleGroupFilter} onClick={() => setGroupFilter('')}>All groups <span>{matching.length}</span></button>
              {myGroups.map((item) => <button className="dashboard-pill" aria-pressed={visibleGroupFilter === item.id} key={item.id}
                onClick={() => setGroupFilter(visibleGroupFilter === item.id ? '' : item.id)}><GroupPicture group={item} /> {item.name} <span>{yearByGroup.get(item.id)?.length ?? 0}</span></button>)}
            </div>}
            <div className="filters">
              <label><CalendarDays size={16} /><select id="year-filter" name="year" aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((item) => <option key={item}>{item}</option>)}{!group && <option value={0}>All years</option>}</select><ChevronDown size={13} /></label>
              {group && <label><Users size={16} /><select id="member-filter" name="member" aria-label="Member" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)}><option value="">All members</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select><ChevronDown size={13} /></label>}
              <label><Circle size={15} /><select id="status-filter" name="status" aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([item, label]) => <option key={item} value={item}>{label}</option>)}</select><ChevronDown size={13} /></label>
              <label><Compass size={16} /><select id="category-filter" name="category" aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={13} /></label>
            </div>
            {filtered.length === 0 && (group || dashboard === 'all' || !myGroups.length) && <div className="empty"><BookOpen size={28} /><h3>{!group && !myGroups.length ? 'Join or create a group to add goals.' : matching.length ? 'No goals match these filters.' : year ? 'No goals for this year.' : 'No goals yet.'}</h3>{(group ? joined : myGroups.length > 0) && <button className="button outline" onClick={() => setModal({ kind: 'add', groupId: visibleGroupFilter })}><Plus size={17} /> Add a goal</button>}</div>}
            {!group ? dashboard === 'all' ? <div className="goal-grid">{unified.map(renderCard)}</div>
              : <div className="dashboard-groups">{myGroups.filter((item) => !visibleGroupFilter || item.id === visibleGroupFilter).map((item) => {
                const total = yearByGroup.get(item.id) ?? [];
                const goals = filteredByGroup.get(item.id) ?? [];
                return <section className="dashboard-group notebook" key={item.id} aria-label={item.name}>
                  <header className="dashboard-group-header">
                    <h3><GroupPicture group={item} /> {item.name}</h3>
                    <span className="dashboard-progress">{total.filter((goal) => goal.status === 'achieved').length} / {total.length} achieved</span>
                    <div className="dashboard-actions">
                      <button className="button outline small" onClick={() => navigate(item.id)} aria-label={`Open ${item.name}`}>Open group</button>
                      <button className="button outline small" onClick={() => setModal({ kind: 'add', groupId: item.id })} aria-label={`Add goal to ${item.name}`}><Plus size={16} /> Add goal</button>
                    </div>
                  </header>
                  {goals.length ? <div className="goal-grid">{goals.map(renderCard)}</div> : <p className="dashboard-empty">{total.length ? 'No goals match these filters.' : 'No goals yet.'}</p>}
                </section>;
              })}</div>
              : <div className="member-sheets">{members.map((member) => {
                const goals = filtered.filter((item) => item.authorId === member.id);
                return goals.length > 0 && <section className="member-sheet notebook" key={member.id}><header><Avatar member={member} /><h3 className="handwritten">Metas {year} — {member.name}</h3><span>{goals.length} {goals.length === 1 ? 'goal' : 'goals'}</span></header><div className="goal-grid">{goals.map(renderCard)}</div></section>;
              })}</div>}
          </section>}
          </>}
        </div>
      </main>
    </div>
    {signInOpen && <SignInDialog emailDelivery={auth.emailDelivery} onClose={() => setSignInOpen(false)} onSignIn={switchSession} />}
    {invite !== null && !signInOpen && <InviteJoin key={invite} code={invite} signedIn={Boolean(auth.user)} autoJoin={autoJoin}
      onClose={dismissInvite} onSignIn={() => setSignInOpen(true)} onJoined={joinedInvite} />}
    {modal?.kind === 'invite' && <InviteShare group={modal.group} owner={modal.group.memberIds[0] === active}
      onClose={() => setModal(undefined)} onCopied={() => setToast({ text: 'Link copied!' })} />}
    {modal?.kind === 'profile' && <ProfileDialog member={current} mutate={mutate} onClose={() => setModal(undefined)} />}
    {(modal?.kind === 'add' || modal?.kind === 'edit') && <GoalForm active={active} enforceAuthor={!auth.previewAllowed} state={state} group={group} defaultGroup={modal.kind === 'add' ? modal.groupId : undefined} year={year || 2026} goal={modal.kind === 'edit' ? modal.goal : undefined} mutate={mutate} onSaved={goalSaved} onClose={() => setModal(undefined)} />}
    {(modal?.kind === 'group' || modal?.kind === 'member') && <GroupForm state={state} active={active} signedIn={Boolean(auth.user)} group={modal.kind === 'member' ? group : undefined} mutate={mutate} onCreated={(id, years) => {
      changeView({ location: id, active: view.active, year: yearFor(id, years), tab: 'goals' });
      resetFilters();
      setToast(undefined);
    }} onClose={() => setModal(undefined)} />}
    {modal?.kind === 'copy' && <CopyGoalsDialog group={modal.group} sources={copySources} mutate={mutate} onClose={() => setModal(undefined)} onCopied={(result) => {
      const current = new Set(groupGoals.map(({ id }) => id));
      const added = result.goals.filter((goal) => goal.groupId === modal.group.id && !current.has(goal.id));
      if (added.length && !added.some((goal) => goal.year === year)) setYear(Math.min(...added.map((goal) => goal.year)));
      if (added.length) resetFilters();
      setToast({ text: added.length ? `${added.length} ${added.length === 1 ? 'goal' : 'goals'} copied.` : 'No new goals to copy.' });
    }} />}
    {modal?.kind === 'delete' && <Dialog title="Delete this goal?" onClose={() => { setError(''); setModal(undefined); }}>
      <p>“{modal.goal.title}” will be permanently deleted{copiesOf(modal.goal).length > 1 ? ` from ${myGroupsById.get(modal.goal.groupId)?.name} only` : ''}.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button className="button outline" onClick={() => { setError(''); setModal(undefined); }}>Cancel</button><button className="button primary" disabled={busy} onClick={async () => { if (await action(`/goals/${modal.goal.id}`, 'DELETE')) setModal(undefined); }}>Delete goal</button></div>
    </Dialog>}
    {modal?.kind === 'manage' && group && <ManageGroup group={group} state={state} active={active} canManage={managesGroup} mutate={mutate} onClose={() => setModal(undefined)} onDeleted={() => navigate('home')} />}
    {modal?.kind === 'pick-group' && <Dialog title="Choose a group" onClose={() => setModal(undefined)}>
      <div className="checkin-group-picker">{myGroups.map((item) => <button key={item.id} className="button outline" onClick={() => setModal({ kind: 'checkin', group: item })}><GroupPicture group={item} /> {item.name}</button>)}</div>
    </Dialog>}
    {modal?.kind === 'checkin' && <CheckinForm key={modal.group.id} group={modal.group} active={active} goals={state.goals.filter((item) => item.groupId === modal.group.id && item.authorId === active)} goal={modal.goal}
      mutate={mutate} onClose={() => setModal(undefined)} onSaved={() => {
        const target = modal.group.id;
        resetFilters();
        if (!isFeed) navigate(target, view.active, 'checkins');
        setModal(undefined);
        setToast({ text: 'Check-in posted.' });
      }} />}
    {rollover && <RolloverDialog saving={busy} onClose={() => setRollover(undefined)} onChoose={async (decision) => {
      const { goal, status } = rollover;
      await action(`/goals/${goal.id}`, 'PATCH', { status, undoRollover: decision });
      setRollover(undefined);
    }} />}
    {walk && group && <Walkthrough group={group} year={year} editorId={groupRolesEnforced ? active : undefined} members={members} goals={matching} allGoals={state.goals} copiesOf={copiesOf} mutate={mutate} onBegin={() => trackEvent('walkthroughRuns')} onClose={() => setWalk(false)} onAddGoal={() => { setWalk(false); setModal({ kind: 'add' }); }} onNextYear={() => { setYear(year + 1); setWalk(false); }} onAnnualRecap={openAnnualRecap} />}
    {modal?.kind === 'share' && <ShareCard name={group?.name ?? current?.name ?? 'My Goals'} period={year ? String(year) : 'All years'}
      sections={[goalSheetSection(group ? matching : clusters.filter((copies) => !year || copies[0].year === year).map(newest), activeStreak(myCheckins))]} onClose={() => setModal(undefined)} onEvent={trackEvent} />}
    {modal?.kind === 'annual' && group && <ShareCard name={group.name} period={String(year)}
      sections={recapSections(group.id, year, state)} onClose={() => setModal(undefined)} onEvent={trackEvent}
      unexpectedEditor={joined ? <UnexpectedMomentEditor save={async (text) => { await mutate(`/groups/${group.id}/unexpected-moments`, 'POST', { year, text }); }} /> : undefined} />}
    <div className="toast-region" aria-live="polite">{toast && !walk && <div className="toast"><Check size={18} /><span>{toast.text}</span>
      {toast.year && <button className="button outline small" onClick={() => { setYear(toast.year!); resetFilters(); setToast(undefined); }}>View {toast.year}</button>}
      <button className="icon-button" aria-label="Dismiss confirmation" onClick={() => setToast(undefined)}><X size={17} /></button></div>}</div>
  </PhotoActor.Provider>;
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Target; label: string; value: string; tone: string }) {
  return <div className="stat"><span className={`stat-icon ${tone}`}><Icon size={21} /></span><div><span>{label}</span><strong>{value}</strong></div></div>;
}

function GoalCard({ goal, showYear, badges, alsoIn, mixedStatus, busy, canEdit, canReact, onEdit, onDelete, onStatus, onReaction, onCheckin }: {
  goal: Goal; showYear: boolean; badges: Group[]; alsoIn: boolean; mixedStatus: boolean; busy: boolean; canEdit: boolean; canReact: boolean; onEdit: () => void; onDelete: () => void;
  onStatus: (status: Status) => void; onReaction: (emoji: Cheer) => void; onCheckin?: () => void;
}) {
  return <article className={`goal-card category-${goal.category.toLowerCase()}${goal.status === 'achieved' ? ' goal-achieved' : ''}`}>
    <div className="card-top"><div className="card-labels">{showYear && <span className="card-group">{goal.year}</span>}<span className="category-tag">{goal.category}</span></div>
      {canEdit && <details className="card-menu"><summary className="icon-button" aria-label={`Actions for ${goal.title}`}><Ellipsis size={21} /></summary><div><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onEdit(); }}>Edit goal</button><button onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); onDelete(); }}>Delete goal</button></div></details>}
    </div>
    <h3>{goal.title}</h3>
    {badges.length > 0 && <div className="goal-group-badges">{alsoIn && <span>Also in:</span>}{badges.map((item) => <span className="goal-group-badge" key={item.id}><GroupPicture group={item} /> {item.name}</span>)}</div>}
    {mixedStatus && <p className="field-hint">Status differs by group.</p>}
    {goal.notes && <p className="goal-notes">{goal.notes}</p>}
    <GoalPhoto goal={goal} />
    <div className="card-bottom"><StatusSelect status={goal.status} title={goal.title} disabled={busy || !canEdit} onChange={onStatus} />
      <Reactions item={goal} disabled={busy || !canReact} onReaction={onReaction} />
    </div>
    {onCheckin && <button className="goal-checkin" disabled={busy} onClick={onCheckin}><Activity size={15} /> Check in</button>}
  </article>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
