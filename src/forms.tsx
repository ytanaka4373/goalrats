import { useState, type FormEvent } from 'react';
import { List, PencilLine, Trash2, UserMinus } from 'lucide-react';
import { Dialog, GroupIcon, GroupPicture, groupIconOptions } from './components';
import { goalTitleLength, hasMeasurableTarget, MAX_GOAL_TITLE_LENGTH } from './goal-title.mjs';
import { categories, type Category, type Goal, type Group, type Mutation, type State, type Visibility } from './model';
import { PhotoField, photoPayload } from './photos';
import { quickListEntries, quickListOverflow } from './quick-list.mjs';
import { goalCopies } from './shared-goals.mjs';

const okrSeparator = ' — ';

export function GoalForm({ state, active, enforceAuthor, group, defaultGroup, goal, year, mutate, onSaved, onClose }: {
  state: State; active: string; enforceAuthor: boolean; group?: Group; defaultGroup?: string; goal?: Goal; year: number; mutate: Mutation; onSaved: (count: number, year: number, edited: boolean) => void; onClose: () => void;
}) {
  const groups = state.groups.filter((item) => item.memberIds.includes(active) && (!item.accountOwned || active.startsWith('account-')));
  const [groupIds, setGroupIds] = useState(() => {
    const initial = groups.find((item) => item.id === (defaultGroup || group?.id)) ?? groups[0];
    return initial ? [initial.id] : [];
  });
  const selectedGroup = groups.find((item) => item.id === groupIds[0]);
  const chooseAuthor = !enforceAuthor && groupIds.length === 1 && !selectedGroup?.accountOwned;
  const authors = state.members.filter((member) => selectedGroup?.memberIds.includes(member.id));
  const [author, setAuthor] = useState(goal?.authorId ?? (authors.some((member) => member.id === active) ? active : authors[0]?.id ?? ''));
  const [category, setCategory] = useState<Category>(goal?.category ?? 'Fun');
  const [goalYear, setGoalYear] = useState(goal?.year ?? year);
  const [title, setTitle] = useState(goal?.title ?? '');
  const [template, setTemplate] = useState(false);
  const [objective, setObjective] = useState('');
  const [keyResult, setKeyResult] = useState('');
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [photo, setPhoto] = useState<File | null>();
  const [list, setList] = useState('');
  const [quick, setQuick] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const entries = quickListEntries(list);
  const goalTitle = template ? [objective.trim(), keyResult.trim()].filter(Boolean).join(okrSeparator) : title.trim();
  const length = goalTitleLength(goalTitle);
  const longTitle = length > MAX_GOAL_TITLE_LENGTH;
  const measurable = hasMeasurableTarget(template ? keyResult : goalTitle);
  const longLine = quick ? quickListOverflow(entries) : undefined;
  const titles = quick ? entries.map((entry) => entry.title) : [goalTitle];
  const shared = goal?.authorId === active && goalCopies(goal, state.goals.filter((item) => groups.some(({ id }) => id === item.groupId))).length > 1;

  function toggleGroup(id: string) {
    setGroupIds((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]);
    setAuthor(active);
    setError('');
  }

  function toggleTemplate() {
    if (template) setTitle(goalTitle);
    else {
      const separator = title.indexOf(okrSeparator);
      setObjective(separator < 0 ? title : title.slice(0, separator));
      setKeyResult(separator < 0 ? '' : title.slice(separator + okrSeparator.length));
    }
    setTemplate(!template);
    setError('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!titles.length || titles.some((item) => !item)) return setError('Write at least one goal.');
    if (quick ? longLine : longTitle) return;
    if (titles.length > 50) return setError('Add up to 50 goals at a time.');
    if (titles.length * groupIds.length > 250) return setError('Choose fewer goals or groups (250 total copies per save).');
    setSaving(true);
    try {
      if (goal) await mutate(`/goals/${goal.id}`, 'PATCH', {
        ...(goalTitle !== goal.title ? { title: goalTitle } : {}),
        ...(notes !== goal.notes ? { notes } : {}),
        ...(category !== goal.category ? { category } : {}),
        photo: await photoPayload(photo),
      });
      else await mutate(quick ? '/goals/bulk' : '/goals', 'POST', { groupIds, authorId: group && chooseAuthor ? author : active, year: goalYear, category, titles, notes: quick ? '' : notes, photo: quick ? undefined : await photoPayload(photo) });
      onSaved(titles.length, goalYear, Boolean(goal));
      onClose();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  return <Dialog title={goal ? 'Edit goal' : 'Add goal'} onClose={onClose}>
    <form onSubmit={submit}>
      {!goal && <>
        <div className="segmented">
          <button type="button" aria-pressed={!quick} onClick={() => { setQuick(false); setError(''); }}><PencilLine size={16} /> Single Goal</button>
          <button type="button" aria-pressed={quick} onClick={() => { setQuick(true); setError(''); }}><List size={17} /> Quick List</button>
        </div>
        <fieldset>
          <legend>Groups</legend>
          <div className="goal-group-picker">{groups.map((item) => <label key={item.id}>
            <input type="checkbox" name="groupIds" value={item.id} checked={groupIds.includes(item.id)} onChange={() => toggleGroup(item.id)} />
            <GroupPicture group={item} /> {item.name}
          </label>)}</div>
        </fieldset>
        <div className="form-grid">
          {group && chooseAuthor && <label>Writing for<select id="goal-author" name="authorId" value={author} required onChange={(e) => setAuthor(e.target.value)}>{authors.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
          <label>Year<input id="goal-year" name="year" type="number" min="1900" max="9998" required value={goalYear || ''} onChange={(e) => setGoalYear(Number(e.target.value))} /></label>
        </div>
      </>}
      {shared && <p className="field-hint">Title, category and status sync across groups. Notes and photo edits stay in this group.</p>}
      {quick
        ? <div><label>Goals <span className="field-hint">One goal per line, up to {MAX_GOAL_TITLE_LENGTH} characters.</span><textarea id="goal-list" name="titles" className="ruled-input" rows={5} value={list} aria-invalid={Boolean(longLine)} aria-describedby={longLine ? 'goal-list-limit' : undefined} onChange={(e) => { setList(e.target.value); if (quickListEntries(e.target.value).length) setError(''); }} /></label>
          {longLine && <p id="goal-list-limit" className="error" role="status">Line {longLine.line}: {longLine.length} / {MAX_GOAL_TITLE_LENGTH} characters.</p>}</div>
        : <><div className="goal-title-fields">
            {template ? <div className="form-grid">
              <label>Objective<input id="goal-objective" name="objective" placeholder="Run a half marathon" value={objective} aria-invalid={longTitle} aria-describedby="goal-title-status" onChange={(e) => { setObjective(e.target.value); setError(''); }} /></label>
              <label>Key Result<input id="goal-key-result" name="keyResult" placeholder="Finish under 2h by Oct" value={keyResult} aria-invalid={longTitle} aria-describedby="goal-title-status" onChange={(e) => { setKeyResult(e.target.value); setError(''); }} /></label>
            </div> : <label>Goal<input id="goal-title" name="title" placeholder="Objective + measurable result (e.g., Run 21K by Oct)" value={title} aria-invalid={longTitle} aria-describedby="goal-title-status" onChange={(e) => { setTitle(e.target.value); if (e.target.value.trim()) setError(''); }} /></label>}
            {template && goalTitle && <p className="goal-title-preview">{goalTitle}</p>}
            <div id="goal-title-status" className="goal-title-status">
              <button type="button" className="goal-template-toggle" aria-pressed={template} onClick={toggleTemplate}>Use OKR template</button>
              {length > 0 && !longTitle && <span className={measurable ? 'measurable' : ''}>{measurable ? 'Target detected' : 'Try a number or deadline'}</span>}
              <span className={`title-counter${longTitle ? ' over' : length >= 120 ? ' near' : ''}`} aria-label={`${length} of ${MAX_GOAL_TITLE_LENGTH} characters`}>{length} / {MAX_GOAL_TITLE_LENGTH}</span>
            </div>
          </div>
          <label>Notes <span className="optional">(optional)</span><textarea id="goal-notes" name="notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <PhotoField label="Goal photo" current={goal?.photoUrl} photo={photo} onChange={setPhoto} /></>}
      <label>{quick ? 'Category for this list' : 'Category'}<select id="goal-category" name="category" value={category} onChange={(e) => setCategory(e.target.value as Category)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving || (!goal && (!groupIds.length || groupIds.length > 50)) || (quick ? Boolean(longLine) : longTitle)}>{saving ? 'Saving…' : goal ? 'Save changes' : quick ? `Add ${titles.length || ''} goal${titles.length === 1 ? '' : 's'}` : 'Add goal'}</button></div>
    </form>
  </Dialog>;
}

type CopySelection = { sourceGroupId: string; goalIds: string[] };

export function goalSources(state: State, active: string, target?: Group) {
  const ownGoals = state.goals.filter((goal) => goal.authorId === active);
  return state.groups.filter((group) => group.id !== target?.id && group.memberIds.includes(active))
    .map((group) => ({ group, goals: ownGoals.filter((goal) => goal.groupId === group.id) }))
    .filter(({ goals }) => goals.length > 0);
}

function CopyGoalFields({ sources, selection, onChange, visibility }: {
  sources: ReturnType<typeof goalSources>; selection?: CopySelection; onChange: (next?: CopySelection) => void; visibility: Visibility;
}) {
  const source = sources.find(({ group }) => group.id === selection?.sourceGroupId);
  return <>
    <label>Copy my goals from<select value={selection?.sourceGroupId ?? ''} onChange={(event) => {
      const next = sources.find(({ group }) => group.id === event.target.value);
      onChange(next && { sourceGroupId: next.group.id, goalIds: next.goals.map(({ id }) => id) });
    }}>
      <option value="">None</option>
      {sources.map(({ group, goals }) => <option key={group.id} value={group.id}>{group.name} ({goals.length} {goals.length === 1 ? 'goal' : 'goals'})</option>)}
    </select></label>
    {source && selection && <fieldset className="goal-copy-picker">
      <legend>Goals to copy</legend>
      <label><input type="checkbox" checked={selection.goalIds.length === source.goals.length} onChange={(event) => {
        onChange({ ...selection, goalIds: event.target.checked ? source.goals.map(({ id }) => id) : [] });
      }} /> All goals</label>
      {source.goals.map((goal) => <label key={goal.id}><input type="checkbox" checked={selection.goalIds.includes(goal.id)} onChange={(event) => {
        onChange({ ...selection, goalIds: event.target.checked ? [...selection.goalIds, goal.id] : selection.goalIds.filter((id) => id !== goal.id) });
      }} /> {goal.title} <span className="optional">({goal.year})</span></label>)}
    </fieldset>}
    {source?.group.visibility === 'private' && visibility === 'public' && <p className="field-hint">Copied goals and photos will be visible to anyone in the public group.</p>}
  </>;
}

export function CopyGoalsDialog({ group, sources, mutate, onCopied, onClose }: {
  group: Group; sources: ReturnType<typeof goalSources>; mutate: Mutation; onCopied: (state: State) => void; onClose: () => void;
}) {
  const [selection, setSelection] = useState<CopySelection>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selection?.goalIds.length || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await mutate(`/groups/${group.id}/copy-goals`, 'POST', selection);
      onCopied(result);
      onClose();
    } catch (problem) { setError((problem as Error).message); }
    finally { setSaving(false); }
  }
  return <Dialog title="Copy from group" onClose={() => { if (!saving) onClose(); }}>
    <form onSubmit={submit}>
      <CopyGoalFields sources={sources} selection={selection} onChange={setSelection} visibility={group.visibility} />
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" disabled={saving} onClick={onClose}>Cancel</button><button className="button primary" disabled={saving || !selection?.goalIds.length}>{saving ? 'Copying…' : 'Copy goals'}</button></div>
    </form>
  </Dialog>;
}

export function GroupForm({ group, state, active, signedIn, mutate, onClose, onCreated }: {
  group?: Group; state: State; active: string; signedIn: boolean; mutate: Mutation; onClose: () => void; onCreated: (id: string, years: number[]) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('friends');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [memberId, setMemberId] = useState('');
  const [photo, setPhoto] = useState<File | null>();
  const [selection, setSelection] = useState<CopySelection>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const accountOnly = Boolean(group?.accountOwned);
  const available = state.members.filter((member) => !group?.memberIds.includes(member.id) && (!group?.accountOwned || member.signedInOnly));
  const sources = !group && signedIn ? goalSources(state, active) : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (group) await mutate(`/groups/${group.id}/members`, 'POST', memberId ? { memberId } : { name });
      else {
        const result = await mutate('/groups', 'POST', { memberId: active, name, description, emoji, visibility, photo: await photoPayload(photo),
          ...(selection?.goalIds.length ? { copyFromGroupId: selection.sourceGroupId, copyGoalIds: selection.goalIds } : {}) });
        const { id } = result.groups[result.groups.length - 1];
        onCreated(id, result.goals.filter((goal) => goal.groupId === id).map(({ year }) => year));
      }
      onClose();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  return <Dialog title={group ? 'Add a friend' : 'New group'} onClose={onClose}>
    <form onSubmit={submit}>
      {group && available.length > 0 && <label>Choose a friend<select id="member-id" name="memberId" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
        <option value="">{accountOnly ? 'Select a friend' : 'Create a new friend'}</option>{available.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
      {accountOnly && !available.length && <p>No signed-in friends available. Friends can join your group while it’s public.</p>}
      {!memberId && !accountOnly && <label>{group ? 'Name' : 'Group name'}<input id="group-name" name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={group ? 60 : 80} /></label>}
      {!group && <><fieldset><legend>Group icon</legend><div className="icon-options">{groupIconOptions.map((icon) => <button key={icon} type="button" title={icon} aria-label={`${icon} icon`} aria-pressed={emoji === icon} onClick={() => setEmoji(icon)}><GroupIcon icon={icon} /></button>)}</div></fieldset>
        <label>Description <span className="optional">(optional)</span><textarea id="group-description" name="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={400} /></label>
        <PhotoField label="Group photo" photo={photo} onChange={setPhoto} />
        <VisibilityField value={visibility} onChange={setVisibility} />
        {sources.length > 0 && <CopyGoalFields sources={sources} selection={selection} onChange={setSelection} visibility={visibility} />}</>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving || (accountOnly && !memberId)}>{saving ? 'Saving…' : group ? 'Add friend' : 'Create group'}</button></div>
    </form>
  </Dialog>;
}

function VisibilityField({ value, onChange }: { value: Visibility; onChange: (value: Visibility) => void }) {
  return <label>Visibility<select id="group-visibility" name="visibility" value={value} onChange={(e) => onChange(e.target.value as Visibility)}>
    <option value="private">Private — invited members only</option>
    <option value="public">Public — anyone can browse</option>
  </select></label>;
}

export function ManageGroup({ group, state, active, canManage, mutate, onClose, onDeleted }: {
  group: Group; state: State; active: string; canManage: boolean; mutate: Mutation; onClose: () => void; onDeleted: () => void;
}) {
  const [name, setName] = useState(group.name);
  const [visibility, setVisibility] = useState(group.visibility);
  const [photo, setPhoto] = useState<File | null>();
  const [confirm, setConfirm] = useState<{ label: string; member?: string; leave?: boolean }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const path = `/groups/${group.id}`;
  const members = state.members.filter((member) => group.memberIds.includes(member.id));
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try { await mutate(path, 'PATCH', { name, visibility, photo: await photoPayload(photo) }); onClose(); }
    catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }
  async function remove() {
    if (!confirm) return;
    setSaving(true);
    setError('');
    try {
      if (confirm.leave) await mutate(`${path}/leave`, 'POST', { memberId: active });
      else await mutate(confirm.member ? `${path}/members/${confirm.member}` : path, 'DELETE');
      if (confirm.member && confirm.member !== active) setConfirm(undefined);
      else { onDeleted(); onClose(); }
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }
  return <Dialog title={confirm ? (confirm.leave ? 'Leave this group?' : confirm.member ? 'Remove this member?' : 'Delete this group?') : canManage ? 'Manage group' : 'Membership'} onClose={onClose}>
    {confirm ? <>
      <p>{confirm.leave ? 'Your goals, check-ins, photos, and comments will be removed from this group.' : confirm.member ? `${confirm.label} and their goals, check-ins, photos, and comments will be removed from this group only.` : `“${confirm.label}” and all its goals, check-ins, photos, and comments will be permanently deleted.`}</p>
      <div className="dialog-actions"><button className="button outline" disabled={saving} onClick={() => { setConfirm(undefined); setError(''); }}>Cancel</button><button className="button primary" disabled={saving} onClick={() => void remove()}>{confirm.leave ? 'Leave group' : confirm.member ? 'Remove member' : 'Delete group'}</button></div>
    </> : <>
      {canManage && <><form onSubmit={save}><label>Group name<input id="manage-group-name" name="name" value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} /></label>
        <VisibilityField value={visibility} onChange={setVisibility} />
        <PhotoField label="Group photo" current={group.imageUrl} photo={photo} onChange={setPhoto} />
        <button className="button outline" disabled={saving || (name.trim() === group.name && visibility === group.visibility && photo === undefined)}>Save changes</button></form>
      <div className="manage-members"><h3>Members</h3>{members.map((member) => <div key={member.id}><span>{member.name}</span><button className="button outline small" aria-label={`Remove ${member.name}`} disabled={saving || members.length === 1} onClick={() => setConfirm({ label: member.name, member: member.id })}><UserMinus size={16} /> Remove</button></div>)}</div></>}
      <div className="dialog-actions"><button className="button outline" disabled={saving || members.length === 1} onClick={() => setConfirm({ label: group.name, member: active, leave: true })}>Leave group</button>
        {canManage && <button className="button outline danger" disabled={saving} onClick={() => setConfirm({ label: group.name })}><Trash2 size={16} /> Delete group</button>}</div>
    </>}
    {error && <p role="alert" className="error">{error}</p>}
  </Dialog>;
}
