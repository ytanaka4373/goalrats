import { useState, type FormEvent } from 'react';
import { Dialog } from './components';
import { type Member, type Mutation } from './model';
import { PhotoField, photoPayload } from './photos';
import { sessionHeaders, setSessionToken } from './session';

export type Auth = {
  user: { id: string; name: string; preview: boolean } | null;
  emailDelivery: 'password' | 'direct' | 'resend' | 'preview' | 'unavailable';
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
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function loading(value: boolean) { setBusy(value); onBusy(value); }
  function switchMode(next: 'signin' | 'signup') { setMode(next); setError(''); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loading(true);
    setError('');
    try {
      const path = mode === 'signup' ? 'email/signup' : 'email/signin';
      const payload = mode === 'signup' ? { name, email, password } : { email, password };
      onSignIn(await authRequest(path, 'POST', payload));
    } catch (problem) { setError((problem as Error).message); }
    finally { loading(false); }
  }
  return <form onSubmit={submit}>
    <div className="segmented" role="group" aria-label="Account access" style={{ marginBottom: '0.75rem' }}>
      <button type="button" className={mode === 'signin' ? 'active' : ''} aria-pressed={mode === 'signin'} disabled={busy} onClick={() => switchMode('signin')}>Sign in</button>
      <button type="button" className={mode === 'signup' ? 'active' : ''} aria-pressed={mode === 'signup'} disabled={busy} onClick={() => switchMode('signup')}>Create account</button>
    </div>
    {mode === 'signup' && <label>Name<input autoComplete="name" required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>}
    <label>Email<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label>Password <span className="optional">(8–128 chars)</span><input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions email-actions">
      <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}</button>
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
