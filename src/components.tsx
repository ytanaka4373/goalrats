import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Check, ChevronDown, Clock3, Circle, Flame, Globe, GraduationCap, Heart, Lock, Orbit, PartyPopper, RotateCcw, Route, TowerControl, Users, Wrench, X } from 'lucide-react';
import { cheers, statuses, type Cheer, type Goal, type Group, type Member, type Status, type Visibility } from './model';
import { usePhotoUrl } from './photos';

const groupIcons = { college: GraduationCap, runners: Route, tokyo: TowerControl, friends: Users, orbit: Orbit, books: BookOpen, tools: Wrench };
export const groupIconOptions = Object.keys(groupIcons);

export function GroupIcon({ icon, size = 19 }: { icon: string; size?: number }) {
  const key = ({ '🎓': 'college', '🏃': 'runners', '🗼': 'tokyo' } as Record<string, string>)[icon] ?? icon;
  const Icon = Object.hasOwn(groupIcons, key) ? groupIcons[key as keyof typeof groupIcons] : groupIcons.friends;
  return <Icon aria-hidden="true" size={size} />;
}

export function GroupPicture({ group }: { group: Group }) {
  const url = usePhotoUrl(group.imageUrl);
  const [failed, setFailed] = useState<string>();
  return url && url !== failed
    ? <img className="group-photo" src={url} alt="" onError={() => setFailed(url)} />
    : <GroupIcon icon={group.emoji} />;
}

export function GoalPhoto({ goal }: { goal: Goal }) {
  const url = usePhotoUrl(goal.photoUrl);
  return url ? <img className="goal-photo" src={url} alt={`Photo for ${goal.title}`} loading="lazy" /> : null;
}

export function VisibilityBadge({ visibility }: { visibility: Visibility }) {
  const Icon = visibility === 'public' ? Globe : Lock;
  return <span className="visibility-badge"><Icon size={14} aria-hidden="true" /> {visibility === 'public' ? 'Public' : 'Private'}</span>;
}

export function Reactions({ item, kind = 'goal', disabled, onReaction }: { item: Pick<Goal, 'title' | 'reactions'>; kind?: 'goal' | 'check-in'; disabled: boolean; onReaction: (emoji: Cheer) => void }) {
  const icons = { '🎉': [PartyPopper, 'Celebrate'], '🔥': [Flame, 'Fire'], '❤️': [Heart, 'Love'] } as const;
  return <div className="reactions" aria-label={`Cheer for this ${kind}`}>{cheers.map((emoji) => {
    const [Icon, label] = icons[emoji];
    return <button type="button" key={emoji} disabled={disabled} aria-label={`${label}: cheer for ${item.title} (${item.reactions[emoji]})`} onClick={() => onReaction(emoji)}><Icon size={15} />{item.reactions[emoji] > 0 && <span>{item.reactions[emoji]}</span>}</button>;
  })}</div>;
}

export function Avatar({ member }: { member: Member }) {
  const url = usePhotoUrl(member.avatarUrl);
  const [failed, setFailed] = useState<string>();
  return <span className="avatar" style={{ background: member.avatarColor }} title={member.name}>
    {url && url !== failed ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(url)} /> : member.initials}
  </span>;
}

export function AvatarStack({ members }: { members: Member[] }) {
  return <div className="avatar-stack" aria-label={members.map((member) => member.name).join(', ')}>{members.map((member) => <Avatar key={member.id} member={member} />)}</div>;
}

export function StatusSelect({ status, title, disabled, onChange }: { status: Status; title: string; disabled: boolean; onChange: (value: Status) => void }) {
  const id = useId();
  const Icon = { not_started: Circle, in_progress: Clock3, achieved: Check, rolled_over: RotateCcw }[status];
  return <label className={`status-pill ${status}`}><Icon size={13} /><span>{statuses[status]}</span><ChevronDown size={12} />
    <select id={id} name="goal-status" aria-label={`Status for ${title}`} value={status} disabled={disabled} onChange={(e) => onChange(e.target.value as Status)}>
      {Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
    </select>
  </label>;
}

export function RolloverDialog({ onChoose, onClose, saving }: { onChoose: (decision: 'keep' | 'remove') => void; onClose: () => void; saving: boolean }) {
  return <Dialog title="Keep the next-year copy?" onClose={onClose}>
    <p>Removing the copy also deletes any changes to it.</p>
    <div className="dialog-actions"><button className="button outline" disabled={saving} onClick={() => onChoose('keep')}>Keep copy</button><button className="button primary" disabled={saving} onClick={() => onChoose('remove')}>Remove copy</button></div>
  </Dialog>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="dialog" ref={ref} aria-labelledby="dialog-heading" onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <div className="dialog-heading"><h2 id="dialog-heading">{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>;
}
