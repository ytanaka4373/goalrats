import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Circle, Clock3, Mail, PartyPopper, Plus, RotateCcw, Shuffle, Sparkles, Trophy, Users, X } from 'lucide-react';
import { Avatar, AvatarStack, GoalPhoto, GroupIcon, Reactions, RolloverDialog } from './components';
import { completion, hasRolloverCopy, statuses, type Cheer, type Goal, type Group, type Member, type Mutation, type Status } from './model';

export function Walkthrough({ group, members, goals, allGoals, copiesOf, year, editorId, mutate, onBegin, onClose, onNextYear, onAddGoal, onAnnualRecap }: {
  group: Group; members: Member[]; goals: Goal[]; allGoals: Goal[]; copiesOf: (goal: Goal) => Goal[]; year: number; editorId?: string; mutate: Mutation; onBegin: () => void; onClose: () => void; onNextYear: () => void; onAddGoal: () => void; onAnnualRecap: () => void;
}) {
  const [stage, setStage] = useState<'intro' | 'review' | 'recap'>('intro');
  const [shuffle, setShuffle] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState<string[]>([]);
  const [memory, setMemory] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [burst, setBurst] = useState(0);
  const [handoff, setHandoff] = useState('');
  const [undoStatus, setUndoStatus] = useState<Status>();
  const [leaving, setLeaving] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const envelope = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const goal = goals.find((item) => item.id === order[index]);
  const canEdit = !editorId || editorId === goal?.authorId;
  const author = members.find((member) => member.id === goal?.authorId);
  const isRevealed = goal && revealed.includes(goal.id);
  const achieved = goals.filter((item) => item.status === 'achieved').length;
  const scores = members.map((member) => ({
    member, total: goals.filter((item) => item.authorId === member.id).length,
    achieved: goals.filter((item) => item.authorId === member.id && item.status === 'achieved').length,
  }));
  const bigDreamers = scores.filter((score) => score.total > 0 && score.total === Math.max(...scores.map((item) => item.total)));
  const goalCrushers = scores.filter((score) => score.achieved > 0 && score.achieved === Math.max(...scores.map((item) => item.achieved)));

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.body.classList.add('walkthrough-open');
    return () => {
      document.body.classList.remove('walkthrough-open');
      window.requestAnimationFrame(() => { if (document.activeElement === document.body) previous?.focus(); });
    };
  }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    if (stage === 'review' && !isRevealed) envelope.current?.focus({ preventScroll: true });
    else heading.current?.focus({ preventScroll: true });
  }, [stage, index, isRevealed]);
  useEffect(() => {
    if (!handoff) return;
    const timer = window.setTimeout(() => setHandoff(''), 1500);
    return () => window.clearTimeout(timer);
  }, [handoff]);
  useEffect(() => {
    if (stage !== 'review' || !canEdit || !isRevealed || !goal || saving || error || undoStatus || memory.trim() === (goal.yearEndNote ?? '')) return;
    const timer = window.setTimeout(() => void save(), 650);
    return () => window.clearTimeout(timer);
  }, [stage, canEdit, isRevealed, goal, memory, saving, error, undoStatus]);
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (undoStatus || document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented) return;
      if (e.key === 'Escape') { e.preventDefault(); void exit(); return; }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || saving) return;
      if (e.key === 'ArrowLeft' && stage === 'recap') { e.preventDefault(); returnToReview(); }
      if (stage !== 'review') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        void move(index + (e.key === 'ArrowLeft' ? -1 : 1));
      } else if (!isRevealed && (e.key === ' ' || e.key === 'Enter') && (!target?.closest('button, a') || target === envelope.current)) {
        e.preventDefault();
        reveal();
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  function begin() {
    const ids = members.flatMap((member) => goals.filter((item) => item.authorId === member.id).map((item) => item.id));
    if (shuffle) for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setOrder(ids);
    setStage('review');
    setMemory(goals.find((item) => item.id === ids[0])?.yearEndNote ?? '');
    onBegin();
  }

  async function save(status?: Status, undoRollover?: 'keep' | 'remove') {
    if (inFlight.current) return false;
    if (!goal || !canEdit) return true;
    const dirty = memory.trim() !== (goal.yearEndNote ?? '');
    if (!dirty && !status) return true;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await mutate(`/goals/${goal.id}`, 'PATCH', { ...(dirty ? { yearEndNote: memory } : {}), ...(status ? { status } : {}), ...(undoRollover ? { undoRollover } : {}) });
      if (status === 'achieved' && goal.status !== 'achieved') setBurst((value) => value + 1);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally { inFlight.current = false; setSaving(false); }
  }

  function setStatus(status: Status) {
    if (goal && status !== 'rolled_over' && hasRolloverCopy(copiesOf(goal), allGoals)) setUndoStatus(status);
    else void save(status);
  }

  async function cheer(emoji: Cheer) {
    if (!goal || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try { await mutate(`/goals/${goal.id}/reactions`, 'POST', { emoji }); }
    catch (err) { setError((err as Error).message); }
    finally { inFlight.current = false; setSaving(false); }
  }

  function reveal() {
    if (!goal || isRevealed) return;
    setHandoff('');
    setRevealed([...revealed, goal.id]);
    if (goal.status === 'achieved') setBurst((value) => value + 1);
  }

  async function exit() {
    if (inFlight.current) return;
    setLeaving(true);
    if (stage !== 'review' || await save()) onClose();
    else setLeaving(false);
  }

  function returnToReview() {
    setBurst(0);
    setStage('review');
  }

  async function move(next: number) {
    if (inFlight.current) return;
    setLeaving(true);
    const saved = await save();
    setLeaving(false);
    if (!saved) return;
    setError('');
    setBurst(0);
    setHandoff('');
    if (next === order.length) { setStage('recap'); setBurst(1); }
    else if (next < 0) { setStage('intro'); setRevealed([]); setIndex(0); }
    else {
      setIndex(next);
      const nextGoal = goals.find((item) => item.id === order[next]);
      setMemory(nextGoal?.yearEndNote ?? '');
      if (!shuffle && next > index && nextGoal?.authorId !== goal?.authorId) setHandoff(members.find((member) => member.id === nextGoal?.authorId)?.name ?? '');
    }
  }

  return <section className="walkthrough" role="dialog" aria-modal="true" aria-labelledby="walk-heading">
    <header className="walk-top"><strong>Year-End Walkthrough</strong>
      <button className="button outline" disabled={saving} onClick={() => void exit()}><X size={17} /> Exit</button>
    </header>
    <div className="walk-scroll" ref={scroll}><div className="walk-content">
      {stage === 'intro' && <div className="intro-paper">
        <div className="walk-emblem"><GroupIcon icon={group.emoji} size={30} /></div>
        <h1 id="walk-heading" tabIndex={-1} ref={heading}>{group.name} · {year}</h1>
        <div className="walk-people"><AvatarStack members={members} /><span>{members.length} friends · {goals.length} goals</span></div>
        <div className="segmented walk-segment">
          <button aria-pressed={!shuffle} onClick={() => setShuffle(false)}><Users size={16} /> Person by Person</button>
          <button aria-pressed={shuffle} onClick={() => setShuffle(true)}><Shuffle size={16} /> Shuffle Order</button>
        </div>
        {goals.length ? <button className="button primary" onClick={begin}>Begin Walkthrough <ArrowRight size={17} /></button>
          : <button className="button primary" onClick={onAddGoal}><Plus size={17} /> Add a goal</button>}
      </div>}
      {stage === 'review' && <>
        <div className="review-progress"><span>Goal {index + 1} of {order.length}</span><span>{group.name} · {year}</span></div>
        <progress max={order.length} value={index + 1} aria-label="Walkthrough progress" />
        {goal && author && <>
          <div className="review-by"><Avatar member={author} /><h1 id="walk-heading" ref={heading} tabIndex={-1}>{author.name}’s goal</h1></div>
          <div className="handoff-area" aria-live="polite">{handoff && <span><Users size={15} /> Up next: {handoff}</span>}</div>
          {!isRevealed
            ? <button className="envelope" ref={envelope} onClick={reveal}><span className="seal"><Mail size={26} /></span><span className="handwritten">Metas {year} — {author.name}</span><span className="unfold-label">Reveal goal</span></button>
            : <div className="revealed-note notebook" key={goal.id}>
              <p className="handwritten">Metas {year} — {author.name}</p>
              <span className="category-tag">{goal.category}</span>
              <h2>{goal.title}</h2>{goal.notes && <p className="goal-notes">{goal.notes}</p>}
              <GoalPhoto goal={goal} />
              {canEdit && <div className="review-actions">
                <button className="button review-status achieved" aria-pressed={goal.status === 'achieved'} disabled={saving} onClick={() => setStatus('achieved')}><PartyPopper size={16} /> Achieved!</button>
                <button className="button review-status in_progress" aria-pressed={goal.status === 'in_progress'} disabled={saving} onClick={() => setStatus('in_progress')}><Clock3 size={16} /> In progress / Partial</button>
                <button className="button review-status rolled_over" aria-pressed={goal.status === 'rolled_over'} disabled={saving} onClick={() => setStatus('rolled_over')}><RotateCcw size={16} /> Roll over to {year + 1}</button>
                <button className="button review-status not_started" aria-pressed={goal.status === 'not_started'} disabled={saving} onClick={() => setStatus('not_started')}><Circle size={16} /> Not started</button>
              </div>}
              <p className="field-hint" aria-live="polite">Current status: {statuses[goal.status]}</p>
              <div className="walk-cheers"><Reactions item={goal} disabled={saving} onReaction={(emoji) => void cheer(emoji)} /></div>
              {canEdit ? <div className="memory-field"><label>Year-end memory <span className="optional">(optional)</span><textarea id="year-end-memory" name="yearEndNote" rows={3} maxLength={2000} value={memory} readOnly={leaving} onChange={(e) => { setMemory(e.target.value); setError(''); }} /></label>
                <p className="field-hint" aria-live="polite">{memory.trim() !== (goal.yearEndNote ?? '') ? (saving ? 'Saving…' : 'Autosaves') : goal.yearEndNote ? 'Saved' : 'Autosaves'}</p>
              </div> : goal.yearEndNote && <p className="goal-notes">{goal.yearEndNote}</p>}
            </div>}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </>}
      {stage === 'recap' && <div className="intro-paper recap">
        <img className="walk-mascot" src="/canva/mascot.webp" alt="" width={88} height={88} />
        <h1 id="walk-heading" tabIndex={-1} ref={heading}>{year} recap</h1>
        <p><strong>{completion(goals.length, achieved)}% achieved</strong> · {achieved} of {goals.length} goals checked off</p>
        <div className="scoreboard">{scores.map(({ member, total, achieved: score }) => <div key={member.id}><Avatar member={member} /><strong>{member.name}</strong><span>{score} / {total} achieved</span></div>)}</div>
        <div className="awards">{goalCrushers.length > 0 && <div><Trophy size={16} /><strong>Goal Crusher</strong><small>Most goals achieved</small><span>{goalCrushers.map(({ member }) => member.name).join(', ')}</span></div>}{bigDreamers.length > 0 && <div><Sparkles size={16} /><strong>Big Dreamer</strong><small>Most goals written</small><span>{bigDreamers.map(({ member }) => member.name).join(', ')}</span></div>}</div>
        {goals.some((item) => item.yearEndNote) && <section className="recap-memories"><h2>Year-end memories</h2>{goals.filter((item) => item.yearEndNote).map((item) => <article key={item.id}><h3>{item.title}</h3><span>{members.find((member) => member.id === item.authorId)?.name}</span><p>{item.yearEndNote}</p></article>)}</section>}
        <div className="recap-actions"><button className="button outline" onClick={onClose}><ArrowLeft size={17} /> Back to group</button><button className="button outline recap-button" onClick={onAnnualRecap}><Trophy size={16} /> Annual Recap</button><button className="button primary" onClick={onNextYear}>See {year + 1} goals <ArrowRight size={17} /></button></div>
      </div>}
    </div></div>
    {stage !== 'intro' && <nav className="review-nav" aria-label="Walkthrough navigation"><button className="button outline" disabled={saving} onClick={() => stage === 'recap' ? returnToReview() : void move(index - 1)}><ChevronLeft size={17} /> Back</button>{stage === 'review' && <button className={`button ${isRevealed ? 'primary' : 'outline'}`} disabled={saving} onClick={() => void move(index + 1)}>{index === order.length - 1 ? 'See recap' : 'Next goal'} <ChevronRight size={17} /></button>}</nav>}
    {burst > 0 && <div className="confetti" key={`${stage}-${burst}`} aria-hidden="true">{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ '--angle': `${i * 360 / 26}deg`, '--distance': `${95 + i % 5 * 35}px`, background: ['#ec5745', '#159774', '#ffb524', '#8b52d0', '#ec55a0', '#2580e6'][i % 6] } as React.CSSProperties} />)}</div>}
    {undoStatus && <RolloverDialog saving={saving} onClose={() => setUndoStatus(undefined)} onChoose={async (decision) => { await save(undoStatus, decision); setUndoStatus(undefined); }} />}
  </section>;
}
