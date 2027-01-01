import { useEffect, useRef, useState } from 'react';
import { Dialog, VisibilityBadge } from './components';
import { inviteUrl } from './navigation';
import { usePhotoUrl } from './photos';
import { sessionHeaders } from './session';
import { type Group, type State } from './model';

type Preview = {
  group: Pick<Group, 'id' | 'name' | 'visibility' | 'imageUrl'> & { memberCount: number };
  alreadyMember: boolean;
};
export type JoinedInvite = State & { groupId: string };

async function inviteRequest<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, { method: body ? 'POST' : 'GET', signal,
    headers: { ...sessionHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Could not load the invite. Try again.');
  return result;
}

export function InviteShare({ group, owner, onClose, onCopied }: {
  group: Group; owner: boolean; onClose: () => void; onCopied: () => void;
}) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const path = `/groups/${group.id}/invite`;

  useEffect(() => {
    const controller = new AbortController();
    inviteRequest<{ inviteCode: string }>(path, {}, controller.signal).then(({ inviteCode }) => {
      if (!controller.signal.aborted) setLink(inviteUrl(inviteCode));
    }).catch((problem) => {
      if (!controller.signal.aborted) setError(problem.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [path]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied!');
      onCopied();
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage('Select and copy the link to share it.');
    }
  }

  async function reset() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { inviteCode } = await inviteRequest<{ inviteCode: string }>(path, { reset: true });
      setLink(inviteUrl(inviteCode));
      setConfirm(false);
      setMessage('New link ready. The old link no longer works.');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  return <Dialog title="Invite friends" onClose={() => { if (!busy || !confirm) onClose(); }}>
    <div className="invite-panel">
      <p>{group.visibility === 'private' ? 'Anyone with this link can join this private group.' : 'Share this link so friends can join your group.'}</p>
      {link && <label>Invite link<input ref={input} value={link} readOnly onFocus={(event) => event.target.select()} /></label>}
      {busy && !link && <p role="status">Getting your invite link…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {confirm && <p>The old link will stop working. Current members will keep access.</p>}
      {link && <div className="dialog-actions">
        {confirm ? <><button className="button outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
          <button className="button danger outline" disabled={busy} onClick={() => void reset()}>Reset invite link</button></>
          : <>{owner && <button className="button outline" disabled={busy} onClick={() => { setConfirm(true); setMessage(''); }}>Reset link</button>}
            <button className="button primary" disabled={busy} onClick={() => void copy()}>Copy invite link</button></>}
      </div>}
    </div>
  </Dialog>;
}

export function InviteJoin({ code, signedIn, autoJoin, onSignIn, onClose, onJoined }: {
  code: string; signedIn: boolean; autoJoin: boolean; onSignIn: () => void; onClose: () => void; onJoined: (state: JoinedInvite) => void;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [problem, setProblem] = useState('');
  const [joining, setJoining] = useState(false);
  const attempted = useRef(false);
  const lock = useRef(false);
  const photo = usePhotoUrl(preview?.group.imageUrl);
  const path = `/invites/${encodeURIComponent(code)}`;

  useEffect(() => {
    const controller = new AbortController();
    inviteRequest<Preview>(path, undefined, controller.signal).then((result) => {
      if (!controller.signal.aborted) setPreview(result);
    }).catch((error) => { if (!controller.signal.aborted) setProblem(error.message); });
    return () => controller.abort();
  }, [path]);

  async function join() {
    if (lock.current) return;
    lock.current = true;
    setJoining(true);
    setProblem('');
    try { onJoined(await inviteRequest<JoinedInvite>(`${path}/join`, {})); }
    catch (error) { setProblem((error as Error).message); }
    finally { lock.current = false; setJoining(false); }
  }

  useEffect(() => {
    if (autoJoin && signedIn && preview && !attempted.current) {
      attempted.current = true;
      void join();
    }
  }, [autoJoin, signedIn, preview]);

  return <Dialog title={preview ? `Join “${preview.group.name}”` : 'Group invite'} onClose={() => { if (!joining) onClose(); }}>
    <div className="invite-panel">
      {photo && <img className="invite-cover" src={photo} alt="" />}
      {preview && <div className="invite-summary"><VisibilityBadge visibility={preview.group.visibility} />
        <span>{preview.group.memberCount} {preview.group.memberCount === 1 ? 'member' : 'members'}</span></div>}
      {problem && <p role="alert" className="error">{problem}</p>}
      {!preview && !problem && <p role="status">Opening invite…</p>}
      {preview && <div className="dialog-actions">
        <button className="button primary" disabled={joining} onClick={signedIn ? () => void join() : onSignIn}>
          {joining ? 'Opening group…' : signedIn ? preview.alreadyMember ? 'Open group' : 'Join group' : 'Sign in or create account to join'}
        </button>
      </div>}
    </div>
  </Dialog>;
}
