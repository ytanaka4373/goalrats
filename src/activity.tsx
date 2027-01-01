import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Activity, Check, ChevronDown, Flame, ImagePlus, Medal, MessageCircle, Plus, Send, Target, Trash2, Trophy, Users, X } from 'lucide-react';
import { activeStreak, goalEffort, rankMembers } from './activity-stats.mjs';
import { Avatar, Dialog, Reactions, VisibilityBadge } from './components';
import { type Checkin, type Goal, type Group, type Member, type Mutation } from './model';
import { maxPhoto, photoData, photoError, photoLimitMB, photoTypes, usePhotoUrl } from './photos';

export function CheckinForm({ group, active, goals, goal, mutate, onClose, onSaved }: {
  group: Group; active: string; goals: Goal[]; goal?: Goal; mutate: Mutation; onClose: () => void; onSaved: () => void;
}) {
  const [goalId, setGoalId] = useState(goal?.id ?? '');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [minutes, setMinutes] = useState('');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState('');
  const [uploadError, setPhotoError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function selectPhoto(next?: File) {
    setPhotoError('');
    if (next && (!photoTypes.includes(next.type) || !next.size || next.size > maxPhoto)) {
      setPhotoError(photoError);
      if (input.current) input.current.value = '';
      setFile(undefined);
    } else setFile(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) { setError('Write a title for your check-in.'); return; }
    setError('');
    setSaving(true);
    try {
      const photo = file ? await photoData(file) : undefined;
      await mutate('/checkins', 'POST', { groupId: group.id, authorId: active, goalId, title, notes, photo,
        ...(goalId && minutes ? { effortMinutes: Number(minutes) } : {}) });
      onSaved();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  return <Dialog title="Log a check-in" onClose={() => { if (!saving) onClose(); }}>
    <p className="checkin-dialog-intro">Group: <strong>{group.name}</strong></p>
    <form onSubmit={submit}>
      <label>Goal<select id="checkin-goal" name="goalId" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
        <option value="">General group check-in</option>
        {goals.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.year}</option>)}
      </select></label>
      <label>Title<input id="checkin-title" name="title" value={title} required maxLength={160} onChange={(e) => { setTitle(e.target.value); setError(''); }} /></label>
      {goalId && <label>Effort (minutes) <span className="optional">(optional)</span><input name="effortMinutes" type="number" inputMode="numeric" min={1} max={1440} step={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>}
      <label>Caption <span className="optional">(optional)</span><textarea id="checkin-caption" name="notes" value={notes} rows={2} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
      <div>
        <label htmlFor="checkin-photo">Photo proof <span className="optional">(optional)</span></label>
        <label className="checkin-upload"><ImagePlus size={19} /><span>{file ? 'Choose a different photo' : 'Choose a photo'}</span>
          <input ref={input} id="checkin-photo" name="photo" type="file" accept="image/*" aria-describedby="photo-help" onChange={(e) => selectPhoto(e.target.files?.[0])} />
        </label>
        <span id="photo-help" className="field-hint">JPG, PNG, GIF, or WebP, up to {photoLimitMB} MB.</span>
        {preview && <div className="checkin-preview"><img src={preview} alt="Check-in photo preview" onError={() => { setPhotoError('This photo could not be opened. Try a different one.'); setFile(undefined); if (input.current) input.current.value = ''; }} /><button type="button" className="icon-button" aria-label="Remove photo" onClick={() => { selectPhoto(); if (input.current) input.current.value = ''; }}><X size={18} /></button></div>}
      </div>
      {(error || uploadError) && <p className="error" role="alert">{error || uploadError}</p>}
      <div className="dialog-actions"><button className="button outline" type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="button primary" disabled={saving}><Send size={16} /> {saving ? 'Posting…' : 'Post check-in'}</button></div>
    </form>
  </Dialog>;
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / 1440), 'day');
}

export function ActivitySummary({ checkins }: { checkins: Checkin[] }) {
  const streak = activeStreak(checkins);
  const total = new Set(checkins.map((item) => item.batchId ?? item.id)).size;
  return <div className="activity-summary" aria-label="Your check-in activity">
    <span><Flame size={15} /> {streak ? `${streak}-day streak` : 'No active streak'}</span>
    <span><Activity size={15} /> {total} {total === 1 ? 'check-in' : 'check-ins'}</span>
  </div>;
}

export function GoalCheckins({ goals, groups, checkins, active, mutate, onSaved, onSignIn, onGroup }: {
  goals: Goal[]; groups: Group[]; checkins: Checkin[]; active: string; mutate: Mutation;
  onSaved: () => void; onSignIn: () => void; onGroup: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [groupId, setGroupId] = useState('');
  const [notes, setNotes] = useState('');
  const [minutes, setMinutes] = useState('');
  const [custom, setCustom] = useState(false);
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState('');
  const lock = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const stats = goalEffort(goals, checkins);
  const rows = stats.rows.sort((a, b) => Number(a.copies[0].status === 'achieved') - Number(b.copies[0].status === 'achieved'));
  const picked = rows.filter(({ copies: [goal] }) => selected.includes(goal.id));
  const targets = new Set(picked.flatMap(({ copies }) => copies.map((goal) => goal.groupId)));
  const general = groups.find((group) => group.id === groupId) ?? groups.find((group) => group.visibility === 'private') ?? groups[0];
  const names = (ids: Set<string>, visibility = false) => groups.filter(({ id }) => ids.has(id))
    .map((group) => group.name + (visibility && group.visibility === 'public' ? ' (public)' : '')).join(' · ');
  const sameTitle = (goal: Goal) => rows.some(({ copies: [other] }) => other.id !== goal.id && other.title === goal.title);

  async function post(goalId?: string) {
    if (lock.current) return;
    lock.current = true;
    setPending(goalId ?? 'form');
    setProblem('');
    try {
      const goalIds = goalId ? [goalId] : picked.map(({ copies }) => copies[0].id);
      await mutate('/checkins/quick', 'POST', { goalIds, ...(goalIds.length ? {} : { groupId: general?.id }),
        ...(goalId ? {} : { notes, effortMinutes: minutes ? Number(minutes) : undefined, photo: file && await photoData(file) }) });
      if (!goalId) {
        setSelected([]);
        setNotes('');
        setMinutes('');
        setCustom(false);
        setFile(undefined);
        if (photoInput.current) photoInput.current.value = '';
      }
      onSaved();
    } catch (error) { setProblem((error as Error).message); }
    finally { lock.current = false; setPending(''); }
  }

  return <section className="effort-page" aria-labelledby="effort-title">
    <header className="hero"><h1 id="effort-title">Check-in</h1></header>
    {active ? groups.length ? <>
      <form className="quick-log" aria-labelledby="quick-log-title" onSubmit={(event) => { event.preventDefault(); void post(); }}>
        <h2 id="quick-log-title">Quick check-in</h2>
        <fieldset disabled={Boolean(pending)}>
          {rows.length > 0 && <div className="quick-chips" role="group" aria-label="Goals worked on">
            {rows.map(({ copies: [goal] }) => <button type="button" className="quick-chip" key={goal.id}
              aria-pressed={selected.includes(goal.id)} onClick={() => setSelected((current) => current.includes(goal.id) ? current.filter((id) => id !== goal.id) : [...current, goal.id])}>
              {goal.title}{sameTitle(goal) && <small> · {goal.year}</small>}
            </button>)}
          </div>}
          <input className="quick-note" name="notes" aria-label="What did you do today?" placeholder="What did you do today?" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />
          <div className="quick-actions">
            <div className="quick-tools" role="group" aria-label="Check-in details">
              {[[15, '15m'], [30, '30m'], [60, '1h']].map(([amount, label]) => <button key={amount} type="button" className="quick-chip" aria-pressed={!custom && minutes === String(amount)}
                onClick={() => { setMinutes(!custom && minutes === String(amount) ? '' : String(amount)); setCustom(false); }}>{label}</button>)}
              <button type="button" className="quick-chip" aria-expanded={custom} onClick={() => { setCustom(!custom); setMinutes(''); }}>Custom</button>
              {custom && <input className="quick-minutes" name="effortMinutes" type="number" inputMode="numeric" aria-label="Effort minutes" placeholder="min"
                min={1} max={1440} step={1} value={minutes} onChange={(event) => setMinutes(event.target.value)} />}
              <label className="quick-chip quick-photo" title="Add photo"><ImagePlus size={17} />
                <input ref={photoInput} name="photo" type="file" accept={photoTypes.join(',')} aria-label="Add photo" onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (!next) return;
                  if (!photoTypes.includes(next.type) || !next.size || next.size > maxPhoto) {
                    event.target.value = '';
                    setFile(undefined);
                    setProblem(photoError);
                  } else { setFile(next); setProblem(''); }
                }} />
              </label>
              {file && <button type="button" className="quick-chip" aria-label="Remove attached photo" onClick={() => {
                setFile(undefined);
                if (photoInput.current) photoInput.current.value = '';
              }}><Check size={13} /> Photo <X size={13} /></button>}
            </div>
            <button className="button primary" disabled={Boolean(pending)}>{pending === 'form' ? 'Posting…' : 'Check in'}</button>
          </div>
          {picked.length ? <p className="quick-destination">Posts to {names(targets, true)}</p> : <label className="quick-destination">General check-in to <select name="groupId" value={general?.id ?? ''} onChange={(event) => setGroupId(event.target.value)}>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}{group.visibility === 'public' ? ' (public)' : ''}</option>)}
          </select></label>}
        </fieldset>
      </form>
      {problem && <p className="error" role="alert">{problem}</p>}
      <dl className="effort-summary">
        <div><dt>Check-ins</dt><dd>{stats.count}</dd></div>
        <div><dt>Day streak</dt><dd>{stats.streak}</dd></div>
        <div><dt>Minutes logged</dt><dd>{stats.totalEffort}</dd></div>
      </dl>
      {rows.length > 0 && <section className="effort-list" aria-labelledby="effort-list-title">
        <h2 id="effort-list-title">Goal effort</h2>
        {rows.map(({ copies, effortMinutes, count, streak, share }) => {
          const [goal] = copies;
          return <article className="effort-row" key={goal.id}>
            <div><h3>{goal.title}{sameTitle(goal) && <small> · {goal.year}</small>}</h3>
              <p>{names(new Set(copies.map(({ groupId }) => groupId)))}</p>
              <div className="effort-meter"><progress max={1} value={share} aria-label={stats.shareByMinutes ? 'Share of goal minutes' : 'Share of goal check-ins'} />
                <span aria-label={`${count} check-ins, ${effortMinutes} minutes, ${streak}-day streak`}>{count}×{effortMinutes > 0 && ` · ${effortMinutes}m`}{streak > 0 && ` · ${streak}d streak`}</span></div>
            </div>
            <button className="quick-chip effort-add" type="button" disabled={Boolean(pending)} aria-label={`Check in for ${goal.title} (${goal.year})`} onClick={() => void post(goal.id)}>{pending === goal.id ? '…' : '+1'}</button>
          </article>;
        })}
      </section>}
    </> : <div className="empty"><h2>Join or create a group to check in</h2><button className="button outline" onClick={onGroup}>Browse groups</button></div>
      : <div className="empty"><h2>Sign in to track your goals</h2><button className="button primary" onClick={onSignIn}>Sign in</button></div>}
  </section>;
}

type SocialOptions = {
  groups: Group[];
  busy: boolean;
  groupUrl: (group: Group) => string;
  onGroup: (group: Group) => void;
  onJoin: (group: Group) => void;
};

export function CheckinFeed({ checkins, members, goals, active, mutate, onLog, social }: {
  checkins: Checkin[]; members: Member[]; goals: Goal[]; active: string; mutate: Mutation; onLog: () => void;
  social?: SocialOptions;
}) {
  const [filter, setFilter] = useState('');
  const [scope, setScope] = useState('all');
  const [pending, setPending] = useState('');
  const [problem, setProblem] = useState<{ id: string; message: string }>();
  const [remove, setRemove] = useState<Checkin>();
  const lock = useRef(false);
  const canPost = members.some((member) => member.id === active);
  const entries = checkins.filter((item) => {
    if (!social) return !filter || item.authorId === filter;
    const group = social.groups.find((group) => group.id === item.groupId);
    const mine = group?.memberIds.includes(active);
    const isPublic = group?.visibility === 'public';
    return scope === 'mine' ? mine : scope === 'public' ? isPublic : mine || isPublic;
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  async function update(id: string, type: '' | '/comments' | '/reactions', body?: object) {
    if (lock.current) return false;
    lock.current = true;
    setPending(id);
    setProblem(undefined);
    try {
      await mutate(`/checkins/${id}${type}`, type ? 'POST' : 'DELETE', { ...body, authorId: active });
      return true;
    } catch (err) {
      setProblem({ id, message: (err as Error).message });
      return false;
    } finally { lock.current = false; setPending(''); }
  }

  return <section className="activity-page" aria-label={social ? 'Social check-ins' : undefined} aria-labelledby={social ? undefined : 'feed-title'}>
    {!social && <><div className="section-heading activity-heading">
      <h2 id="feed-title">Group check-ins</h2>
      <button className="button primary" disabled={!canPost || Boolean(pending)} onClick={() => { setFilter(''); onLog(); }}><Plus size={17} /> Log Check-in</button>
    </div>
    <div className="filters"><label><Users size={16} /><select id="checkin-member" name="member" aria-label="Filter check-ins by member" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All members</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select><ChevronDown size={13} /></label></div>
    {!canPost && <p className="activity-hint">Join this group to post check-ins, comments, and cheers.</p>}</>}
    {social && <div className="feed-filters" role="group" aria-label="Filter social feed">
      {([['all', 'All'], ['mine', 'My Groups'], ['public', 'Public']] as const).map(([id, label]) =>
        <button key={id} className="button outline small" aria-pressed={scope === id} onClick={() => setScope(id)}>{label}</button>)}
    </div>}
    {!entries.length && <div className="empty"><Activity size={28} /><h3>{filter ? 'No check-ins from this member.' : 'No check-ins yet.'}</h3>{filter && <button className="button outline" onClick={() => setFilter('')}>Show all members</button>}</div>}
    <div className="feed-list">{entries.map((item) => {
      const member = members.find((person) => person.id === item.authorId);
      const group = social?.groups.find((group) => item.groupId === group.id);
      const joined = group ? group.memberIds.includes(active) : canPost;
      const linked = item.goalIds ?? (item.goalId ? [item.goalId] : []);
      return member && <CheckinCard key={item.id} item={item} member={member} members={members} goals={goals.filter((goal) => goal.groupId === item.groupId && linked.includes(goal.id))}
        own={item.authorId === active} canPost={joined} pending={Boolean(pending)} error={problem?.id === item.id && !remove ? problem.message : undefined}
        group={group} social={social}
        onUpdate={(type, body) => update(item.id, type, body)} onRemove={() => { setProblem(undefined); setRemove(item); }} />;
    })}</div>
    {remove && <Dialog title="Delete this check-in?" onClose={() => { if (!pending) setRemove(undefined); }}>
      <p>“{remove.title}” and its comments, cheers, and photo will be removed.</p>
      {problem?.id === remove.id && <p className="error" role="alert">{problem.message}</p>}
      <div className="dialog-actions"><button className="button outline" disabled={Boolean(pending)} onClick={() => setRemove(undefined)}>Cancel</button><button className="button primary" disabled={Boolean(pending)} onClick={async () => { if (await update(remove.id, '')) setRemove(undefined); }}>Delete check-in</button></div>
    </Dialog>}
  </section>;
}

function CheckinCard({ item, member, members, goals, own, canPost, pending, error, group, social, onUpdate, onRemove }: {
  item: Checkin; member: Member; members: Member[]; goals: Goal[]; own: boolean; canPost: boolean; pending: boolean; error?: string;
  group?: Group; social?: SocialOptions;
  onUpdate: (type: '/comments' | '/reactions', body: object) => Promise<boolean>; onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const id = useId();
  const photo = usePhotoUrl(item.photoUrl);
  return <article className="feed-card">
    <header className="feed-by"><Avatar member={member} /><div><strong>{member.name}</strong><time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>{relativeTime(item.createdAt)}</time></div>
      {own && <button className="icon-button" aria-label={`Delete check-in: ${item.title}`} disabled={pending} onClick={onRemove}><Trash2 size={17} /></button>}
    </header>
    {group && social && <div className="feed-group-row">
      <a className="feed-group-pill" href={social.groupUrl(group)} onClick={(e) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        social.onGroup(group);
      }}>{group.name} <VisibilityBadge visibility={group.visibility} /></a>
      {!canPost && group.visibility === 'public' && <button className="button outline small" aria-label={`Join ${group.name}`} disabled={social.busy} onClick={() => social.onJoin(group)}>Join</button>}
    </div>}
    {goals.map((goal) => <span className="checkin-goal-chip" key={goal.id}><Target size={13} /> {goal.title}</span>)}
    <h3>{item.title}</h3>
    {item.effortMinutes !== undefined && <span className="checkin-goal-chip"><Activity size={13} /> {item.effortMinutes} min</span>}
    {item.notes && <p className="goal-notes">{item.notes}</p>}
    {photo && <img className="feed-photo" src={photo} loading="lazy" alt={`Photo shared for ${item.title}`} />}
    <div className="feed-actions">
      <Reactions item={item} kind="check-in" disabled={pending || !canPost} onReaction={(emoji) => void onUpdate('/reactions', { emoji })} />
      <button className="button outline small" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><MessageCircle size={15} /> {item.comments.length} {item.comments.length === 1 ? 'comment' : 'comments'}</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div id={id} className="feed-comments" hidden={!open}>
      {item.comments.length === 0 && <p className="activity-hint">No comments yet.</p>}
      {item.comments.map((comment) => {
        const author = members.find((person) => person.id === comment.authorId);
        return author && <div className="feed-comment" key={comment.id}><Avatar member={author} /><div><strong>{author.name}</strong> <time dateTime={comment.createdAt}>{relativeTime(comment.createdAt)}</time><p>{comment.text}</p></div></div>;
      })}
      {canPost && <form className="comment-form" onSubmit={async (e) => {
        e.preventDefault();
        if (draft.trim() && await onUpdate('/comments', { text: draft })) setDraft('');
      }}>
        <input id={`${id}-text`} name="comment" aria-label={`Comment on ${item.title}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} placeholder="Comment" />
        <button className="button outline small" disabled={pending || !draft.trim()}><Send size={14} /> Post</button>
      </form>}
    </div>
  </article>;
}

export function Leaderboard({ members, goals, checkins }: { members: Member[]; goals: Goal[]; checkins: Checkin[] }) {
  const scores = rankMembers(members, checkins, goals);
  return <section className="activity-page" aria-labelledby="leaderboard-title">
    <div className="section-heading activity-heading">
      <div><h2 id="leaderboard-title">Leaderboard</h2><p>10 points per check-in, 25 per goal achieved. Streaks break ties.</p></div>
    </div>
    <ol className="podium" aria-label="Top three members">{scores.slice(0, 3).map(({ member, score }, i) => <li key={member.id} className={`podium-place place-${i + 1}`}>
      <span className="podium-rank">{i === 0 ? <Trophy size={16} /> : <Medal size={16} />} #{i + 1}</span>
      <Avatar member={member} /><strong>{member.name}</strong><span>{score} pts</span>
    </li>)}</ol>
    <div className="score-table"><table>
      <thead><tr><th scope="col">Rank</th><th scope="col">Friend</th><th scope="col"><Activity size={13} /> Check-ins</th><th scope="col"><Flame size={13} /> Streak</th><th scope="col"><Check size={13} /> Achieved</th><th scope="col">Score</th></tr></thead>
      <tbody>{scores.map(({ member, score, checkins: count, streak, achieved }, i) => <tr key={member.id}>
        <td>{i + 1}</td><th scope="row"><span><Avatar member={member} /> {member.name}</span></th><td>{count}</td><td>{streak}d</td><td>{achieved}</td><td><strong>{score}</strong></td>
      </tr>)}</tbody>
    </table></div>
    <p className="activity-hint">Streaks count consecutive check-in days (UTC) through today or yesterday.</p>
  </section>;
}
