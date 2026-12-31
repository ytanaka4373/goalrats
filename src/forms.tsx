import { useState, type FormEvent } from 'react';
import { List, PencilLine } from 'lucide-react';
import { Dialog } from './components';
import { categories, type Category, type Goal, type Group, type Mutation, type State } from './model';
import { parseQuickList } from './quick-list.mjs';

export function GoalForm({ state, active, group, goal, year, mutate, onClose }: {
  state: State; active: string; group?: Group; goal?: Goal; year: number; mutate: Mutation; onClose: () => void;
}) {
  const groups = group ? [group] : state.groups.filter((item) => item.memberIds.includes(active));
  const [groupId, setGroupId] = useState(goal?.groupId ?? groups[0]?.id ?? '');
  const authors = state.members.filter((member) => groups.find((item) => item.id === groupId)?.memberIds.includes(member.id));
  const [author, setAuthor] = useState(goal?.authorId ?? (authors.some((member) => member.id === active) ? active : authors[0]?.id ?? ''));
  const [category, setCategory] = useState<Category>(goal?.category ?? 'Fun');
  const [goalYear, setGoalYear] = useState(goal?.year ?? year);
  const [title, setTitle] = useState(goal?.title ?? '');
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [list, setList] = useState('');
  const [quick, setQuick] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const titles = quick ? parseQuickList(list) : [title.trim()];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!titles.length || titles.some((item) => !item)) return setError('Write at least one goal.');
    if (titles.length > 50 || titles.some((item) => item.length > 180)) return setError('Add up to 50 goals, each 180 characters or fewer.');
    setSaving(true);
    try {
      if (goal) await mutate(`/goals/${goal.id}`, 'PATCH', { title, notes, category });
      else await mutate('/goals', 'POST', { groupId, authorId: author, year: goalYear, category, titles, notes: quick ? '' : notes });
      onClose();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  return <Dialog title={goal ? 'Edit goal' : 'Write a goal'} onClose={onClose}>
    <form onSubmit={submit}>
      {!goal && <>
        <div className="segmented">
          <button type="button" aria-pressed={!quick} onClick={() => setQuick(false)}><PencilLine size={16} /> Single Goal</button>
          <button type="button" aria-pressed={quick} onClick={() => setQuick(true)}><List size={17} /> Quick List</button>
        </div>
        <div className="form-grid">
          <label>Group<select value={groupId} required onChange={(e) => {
            const next = groups.find((item) => item.id === e.target.value);
            setGroupId(e.target.value);
            setAuthor(next?.memberIds.includes(active) ? active : next?.memberIds[0] ?? '');
          }}>{groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {group && <label>Writing for<select value={author} required onChange={(e) => setAuthor(e.target.value)}>{authors.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
          <label>Year<input type="number" min="1900" max="9998" required value={goalYear || ''} onChange={(e) => setGoalYear(Number(e.target.value))} /></label>
        </div>
      </>}
      {quick
        ? <label>Write on paper <span className="field-hint">One goal per line, with or without bullets. Write in any language.</span><textarea className="ruled-input" rows={5} value={list} onChange={(e) => setList(e.target.value)} placeholder={'• Visit a new city\n• Fazer uma trilha com amigos\n• Learn to make fresh pasta'} /></label>
        : <><label>Goal<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={180} placeholder="Something you want to do…" /></label>
          <label>Notes <span className="optional">(optional)</span><textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Make it yours…" /></label></>}
      <label>{quick ? 'Category for this list' : 'Category'}<select value={category} onChange={(e) => setCategory(e.target.value as Category)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving || !groupId}>{saving ? 'Saving…' : goal ? 'Save changes' : quick ? `Add ${titles.length || ''} goal${titles.length === 1 ? '' : 's'}` : 'Add goal'}</button></div>
    </form>
  </Dialog>;
}

export function GroupForm({ group, state, active, mutate, onClose, onCreated }: {
  group?: Group; state: State; active: string; mutate: Mutation; onClose: () => void; onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('');
  const [memberId, setMemberId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const available = state.members.filter((member) => !group?.memberIds.includes(member.id));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (group) await mutate(`/groups/${group.id}/members`, 'POST', memberId ? { memberId } : { name });
      else {
        const result = await mutate('/groups', 'POST', { memberId: active, name, description, emoji });
        onCreated(result.groups[result.groups.length - 1].id);
      }
      onClose();
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  return <Dialog title={group ? 'Add a friend' : 'Start a friend group'} onClose={onClose}>
    <form onSubmit={submit}>
      {group && available.length > 0 && <label>Choose a friend<select value={memberId} onChange={(e) => setMemberId(e.target.value)}>
        <option value="">Create a new friend</option>{available.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
      {!memberId && <label>{group ? 'Name' : 'Group name'}<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={group ? 60 : 80} placeholder={group ? 'Your friend’s name' : 'Weekend Coffee Club'} /></label>}
      {!group && <><label>Group emoji <span className="optional">(optional)</span><input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="☕" maxLength={16} /></label>
        <label>Description <span className="optional">(optional)</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={400} /></label></>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" onClick={onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving ? 'Saving…' : group ? 'Add friend' : 'Create group'}</button></div>
    </form>
  </Dialog>;
}
