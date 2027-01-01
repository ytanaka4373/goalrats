import { useState, type FormEvent } from 'react';
import { Dialog } from './components';
import { type Member, type Mutation } from './model';
import { PhotoField, photoPayload } from './photos';
import { sessionHeaders, setSessionToken } from './session';

export type Auth = {
  user: { id: string; name: string; preview: boolean } | null;
  emailDelivery: 'direct' | 'resend' | 'preview' | 'unavailable';
  previewAllowed: boolean;
  isAdmin: boolean;
};
const embedded = window.self !== window.top;

async function authFetch(path: string, method: string, body?: object, active?: string) {
  const response = await fetch(`/api/auth/${path}`, {
    method, headers: { ...sessionHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(active ? { 'X-Wishbook-Member': active } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Sign-in is temporarily unavailable.');
  return result;
}

export async function authRequest(path: string, method = 'GET', body?: object, active?: string): Promise<Auth> {
  const result = await authFetch(path, method, body, active);
  if (typeof result.previewAllowed !== 'boolean' || !result.emailDelivery) throw new Error('Sign-in is temporarily unavailable.');
  const { sessionToken, ...auth } = result;
  if (embedded && typeof sessionToken === 'string') setSessionToken(sessionToken);
  else if (!auth.user) setSessionToken();
  return auth;
}

export function SignInDialog({ onClose, onSignIn }: Pick<Auth, 'emailDelivery'> & { onClose: () => void; onSignIn: (next: Auth) => void }) {
  const [busy, setBusy] = useState(false);
  return <Dialog title="Sign in or create account" onClose={() => { if (!busy) onClose(); }}>
    <EmailSignIn onBusy={setBusy} onSignIn={onSignIn} />
  </Dialog>;
}

function EmailSignIn({ onBusy, onSignIn }: { onBusy: (value: boolean) => void; onSignIn: (next: Auth) => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function loading(value: boolean) { setBusy(value); onBusy(value); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loading(true);
    setError('');
    try { onSignIn(await authRequest('email/signin', 'POST', { email, name })); }
    catch (problem) { setError((problem as Error).message); }
    finally { loading(false); }
  }
  return <form onSubmit={submit}>
    <label>Email<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label>Name <span className="optional">(optional)</span><input autoComplete="name" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions email-actions">
      <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </div>
  </form>;
}

export function ProfileDialog({ member, mutate, onClose }: { member: Member; mutate: Mutation; onClose: () => void }) {
  const [photo, setPhoto] = useState<File | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (photo === undefined) return;
    setBusy(true);
    setError('');
    try { await mutate('/profile', 'PATCH', { photo: await photoPayload(photo) }); onClose(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title={`${member.name} · Profile`} onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={save}>
      <PhotoField label="Profile photo" current={member.avatarUrl} photo={photo} onChange={setPhoto} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" disabled={busy} onClick={onClose}>Cancel</button><button className="button primary" disabled={busy || photo === undefined}>{busy ? 'Saving…' : 'Save profile'}</button></div>
    </form>
  </Dialog>;
}
