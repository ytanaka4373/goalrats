import { useEffect, useRef, type ReactNode } from 'react';
import { Check, ChevronDown, Clock3, Circle, RotateCcw, X } from 'lucide-react';
import { statuses, type Member, type Status } from './model';

export function Avatar({ member }: { member: Member }) {
  return <span className="avatar" style={{ background: member.avatarColor }} title={member.name}>{member.initials}</span>;
}

export function AvatarStack({ members }: { members: Member[] }) {
  return <div className="avatar-stack" aria-label={members.map((member) => member.name).join(', ')}>{members.map((member) => <Avatar key={member.id} member={member} />)}</div>;
}

export function StatusSelect({ status, title, disabled, onChange }: { status: Status; title: string; disabled: boolean; onChange: (value: Status) => void }) {
  const Icon = { not_started: Circle, in_progress: Clock3, achieved: Check, rolled_over: RotateCcw }[status];
  return <label className={`status-pill ${status}`}><Icon size={13} /><span>{statuses[status]}</span><ChevronDown size={12} />
    <select aria-label={`Status for ${title}`} value={status} disabled={disabled} onChange={(e) => onChange(e.target.value as Status)}>
      {Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
    </select>
  </label>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="dialog" ref={ref} aria-labelledby="dialog-heading" onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <div className="dialog-heading"><h2 id="dialog-heading">{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>;
}
