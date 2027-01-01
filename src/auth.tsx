import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Dialog } from './components';
import { type Member, type Mutation } from './model';
import { PhotoField, photoPayload } from './photos';
import { sessionHeaders, setSessionToken } from './session';

export type Auth = {
  user: { id: string; name: string; preview: boolean } | null;
  emailDelivery: 'resend' | 'preview' | 'unavailable';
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

export function SignInDialog({ emailDelivery, onClose, onSignIn }: Pick<Auth, 'emailDelivery'> & { onClose: () => void; onSignIn: (next: Auth) => void }) {
  const [busy, setBusy] = useState(false);
  return <Dialog title="Sign in or create account" onClose={() => { if (!busy) onClose(); }}>
    {emailDelivery === 'unavailable' ? <p>Email sign-in is temporarily unavailable.</p>
      : <EmailSignIn onBusy={setBusy} onSignIn={onSignIn} />}
  </Dialog>;
}

type EmailChallenge = { delivery: 'preview' | 'resend'; previewCode?: string; expiresInSeconds: number; resendInSeconds: number };

function EmailSignIn({ onBusy, onSignIn }: { onBusy: (value: boolean) => void; onSignIn: (next: Auth) => void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<EmailChallenge>();
  const [resendUntil, setResendUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!resendUntil) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendUntil]);
  function loading(value: boolean) { setBusy(value); onBusy(value); }
  async function requestCode() {
    loading(true);
    setError('');
    try {
      const result: EmailChallenge = await authFetch('email/request-code', 'POST', { email, name });
      setChallenge(result);
      setCode('');
      setResendUntil(Date.now() + result.resendInSeconds * 1000);
      setSeconds(result.resendInSeconds);
    } catch (problem) { setError((problem as Error).message); }
    finally { loading(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge) { await requestCode(); return; }
    loading(true);
    setError('');
    try { onSignIn(await authRequest('email/verify-code', 'POST', { email, code })); }
    catch (problem) { setError((problem as Error).message); }
    finally { loading(false); }
  }
  return <form onSubmit={submit}>
    {!challenge ? <>
      <label>Email<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Name <span className="optional">(optional)</span><input autoComplete="name" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
    </> : <>
      {challenge.delivery === 'preview' ? <p className="preview-inbox" role="status">Preview inbox: code <strong>{challenge.previewCode}</strong></p>
        : <p>Code sent to <strong>{email}</strong>.</p>}
      <label>Verification code<input key={challenge.previewCode ?? resendUntil} autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
        required value={code} onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))} /></label>
      <button className="button outline small" type="button" disabled={busy || seconds > 0} onClick={() => void requestCode()}>{seconds ? `Resend code (${seconds}s)` : 'Resend code'}</button>
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions email-actions">
      {challenge && <button className="button outline" type="button" disabled={busy} onClick={() => {
        setChallenge(undefined); setCode(''); setError('');
      }}><ArrowLeft size={16} /> Change email</button>}
      <button className="button primary" disabled={busy || Boolean(challenge && code.length !== 6)}>{challenge ? 'Verify & Sign in' : 'Send 6-digit code'}</button>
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
