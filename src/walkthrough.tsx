import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Clock3, Mail, RotateCcw, Shuffle, Sparkles, Trophy, Users, X } from 'lucide-react';
import { Avatar, AvatarStack } from './components';
import { completion, statuses, type Goal, type Group, type Member, type Mutation, type Status } from './model';

export function Walkthrough({ group, members, goals, year, mutate, onClose, onNextYear }: {
  group: Group; members: Member[]; goals: Goal[]; year: number; mutate: Mutation; onClose: () => void; onNextYear: () => void;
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
  const goal = goals.find((item) => item.id === order[index]);
  const author = members.find((member) => member.id === goal?.authorId);
  const isRevealed = goal && revealed.includes(goal.id);
  const achieved = goals.filter((item) => item.status === 'achieved').length;
  const scores = members.map((member) => ({
    member, total: goals.filter((item) => item.authorId === member.id).length,
    achieved: goals.filter((item) => item.authorId === member.id && item.status === 'achieved').length,
  }));
  const bigDreamers = scores.filter((score) => score.total > 0 && score.total === Math.max(...scores.map((item) => item.total)));
  const goalCrushers = scores.filter((score) => score.achieved > 0 && score.achieved === Math.max(...scores.map((item) => item.achieved)));

  useEffect(() => { document.body.classList.add('walkthrough-open'); return () => document.body.classList.remove('walkthrough-open'); }, []);

  function begin() {
    const ids = members.flatMap((member) => goals.filter((item) => item.authorId === member.id).map((item) => item.id));
    if (shuffle) for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setOrder(ids);
    setStage('review');
    setMemory(goals.find((item) => item.id === ids[0])?.yearEndNote ?? '');
  }

  async function save(status?: Status) {
    if (!goal) return true;
    const dirty = memory.trim() !== (goal.yearEndNote ?? '');
    if (!dirty && !status) return true;
    setSaving(true);
    setError('');
    try {
      await mutate(`/goals/${goal.id}`, 'PATCH', { ...(dirty ? { yearEndNote: memory } : {}), ...(status ? { status } : {}) });
      if (status === 'achieved' && goal.status !== 'achieved') setBurst((value) => value + 1);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally { setSaving(false); }
  }

  async function move(next: number) {
    if (!(await save())) return;
    setError('');
    setBurst(0);
    if (next === order.length) setStage('recap');
    else if (next < 0) { setStage('intro'); setRevealed([]); setIndex(0); }
    else {
      setIndex(next);
      setMemory(goals.find((item) => item.id === order[next])?.yearEndNote ?? '');
    }
  }

  return <section className="walkthrough" aria-labelledby="walk-heading">
    <header className="walk-top"><div className="eyebrow"><Sparkles size={16} /> YEAR-END WALKTHROUGH</div>
      <button className="button outline" disabled={saving} onClick={async () => { if (stage !== 'review' || await save()) onClose(); }}><X size={17} /> Exit</button>
    </header>
    <div className="walk-content">
      {stage === 'intro' && <div className="intro-paper">
        <div className="walk-emblem">{group.emoji}</div>
        <p className="eyebrow">{group.name} · {year}</p>
        <h1 id="walk-heading">Let’s unfold the year.</h1>
        <p>Take turns opening everyone’s goals. Celebrate the wins, share the stories, and carry a few wishes forward.</p>
        <div className="walk-people"><AvatarStack members={members} /><span>{members.length} friends · {goals.length} goals</span></div>
        <div className="segmented walk-segment">
          <button aria-pressed={!shuffle} onClick={() => setShuffle(false)}><Users size={16} /> Person by Person</button>
          <button aria-pressed={shuffle} onClick={() => setShuffle(true)}><Shuffle size={16} /> Shuffle Order</button>
        </div>
        <button className="button primary" disabled={!goals.length} onClick={begin}>Begin Walkthrough <ArrowRight size={17} /></button>
        {!goals.length && <p className="field-hint">Write a goal for {year} to start the walkthrough.</p>}
      </div>}
      {stage === 'review' && <>
        <div className="review-progress"><span>Goal {index + 1} of {order.length}</span><span>{group.name} · {year}</span></div>
        <progress max={order.length} value={index + 1} aria-label="Walkthrough progress" />
        {goal && author && <>
          <div className="review-by"><Avatar member={author} /><h1 id="walk-heading">{author.name}’s goal</h1></div>
          {!isRevealed
            ? <button className="envelope" onClick={() => setRevealed([...revealed, goal.id])}><span className="seal"><Mail size={26} /></span><span className="handwritten">Metas {year} — {author.name}</span><span className="unfold-label">Tap to unfold wish <Sparkles size={15} /></span></button>
            : <div className="revealed-note notebook" key={goal.id}>
              <p className="handwritten">Metas {year} — {author.name}</p>
              <span className="category-tag">{goal.category}</span>
              <h2>{goal.title}</h2>{goal.notes && <p className="goal-notes">{goal.notes}</p>}
              <div className="review-actions">
                <button className="button review-status achieved" aria-pressed={goal.status === 'achieved'} disabled={saving} onClick={() => void save('achieved')}><Check size={16} /> Achieved! 🎉</button>
                <button className="button review-status in_progress" aria-pressed={goal.status === 'in_progress'} disabled={saving} onClick={() => void save('in_progress')}><Clock3 size={16} /> In progress / Partial</button>
                <button className="button review-status rolled_over" aria-pressed={goal.status === 'rolled_over'} disabled={saving} onClick={() => void save('rolled_over')}><RotateCcw size={16} /> Roll over to {year + 1}</button>
              </div>
              <p className="field-hint" aria-live="polite">Current status: {statuses[goal.status]}</p>
              <div className="memory-field"><label>Year-end memory or story <span className="optional">(optional)</span><textarea rows={2} maxLength={2000} value={memory} onChange={(e) => setMemory(e.target.value)} placeholder="What will you remember about this one?" /></label>
                {memory.trim() !== (goal.yearEndNote ?? '') && <button className="button outline small" onClick={() => void save()} disabled={saving}>Save memory</button>}</div>
            </div>}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <nav className="review-nav" aria-label="Walkthrough navigation"><button className="button outline" disabled={saving} onClick={() => void move(index - 1)}><ChevronLeft size={17} /> Back</button><button className="button primary" disabled={saving} onClick={() => void move(index + 1)}>{index === order.length - 1 ? 'See recap' : 'Next goal'} <ChevronRight size={17} /></button></nav>
        {burst > 0 && <div className="confetti" key={burst} aria-hidden="true">{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ '--angle': `${i * 360 / 26}deg`, '--distance': `${95 + i % 5 * 35}px`, background: ['#ac503b', '#75906b', '#f7c862', '#8775a5'][i % 4] } as React.CSSProperties} />)}</div>}
      </>}
      {stage === 'recap' && <div className="intro-paper recap">
        <div className="walk-emblem"><Trophy size={30} /></div>
        <p className="eyebrow">{group.name} · {year} RECAP</p>
        <h1 id="walk-heading">Look what you did!</h1>
        <p><strong>{completion(goals.length, achieved)}% achieved</strong> · {achieved} of {goals.length} goals checked off</p>
        <div className="scoreboard">{scores.map(({ member, total, achieved: score }) => <div key={member.id}><Avatar member={member} /><strong>{member.name}</strong><span>{score} / {total} achieved</span></div>)}</div>
        <div className="awards">{goalCrushers.length > 0 && <div>🏆 <strong>Goal Crusher</strong><span>{goalCrushers.map(({ member }) => member.name).join(', ')}</span></div>}{bigDreamers.length > 0 && <div>🌟 <strong>Big Dreamer</strong><span>{bigDreamers.map(({ member }) => member.name).join(', ')}</span></div>}</div>
        <div className="recap-actions"><button className="button outline" onClick={onClose}><ArrowLeft size={17} /> Back to group</button><button className="button primary" onClick={onNextYear}>See {year + 1} goals <ArrowRight size={17} /></button></div>
      </div>}
    </div>
  </section>;
}
