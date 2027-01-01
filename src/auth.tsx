import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';
import { Dialog } from './components';
import { type Member, type Mutation } from './model';
import { PhotoField, photoPayload } from './photos';
import { sessionHeaders, setSessionToken } from './session';

type OAuthProvider = 'google' | 'linkedin';
type Provider = OAuthProvider | 'email';
export type Auth = {
  user: { id: string; name: string; provider: Provider; preview: boolean } | null;
  providers: Record<OAuthProvider, boolean>;
  emailDelivery: 'resend' | 'preview' | 'unavailable';
  previewAllowed: boolean;
};
export const providerNames = { email: 'Email', google: 'Google', linkedin: 'LinkedIn' };
const embedded = window.self !== window.top;

async function authFetch(path: string, method: string, body?: object) {
  const response = await fetch(`/api/auth/${path}`, {
    method, headers: { ...sessionHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Sign-in is temporarily unavailable.');
  return result;
}

export async function authRequest(path: string, method = 'GET', body?: object): Promise<Auth> {
  const result = await authFetch(path, method, body);
  if (!result.providers) throw new Error('Sign-in is temporarily unavailable.');
  const { sessionToken, ...auth } = result;
  if (embedded && typeof sessionToken === 'string') setSessionToken(sessionToken);
  else if (!auth.user) setSessionToken();
  return auth;
}

export function ProviderIcon({ provider }: { provider: Provider }) {
  if (provider === 'email') return <Mail size={18} aria-hidden="true" />;
  return provider === 'google' ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
    <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.9-.4-4.3H24v8.1h11a9.4 9.4 0 0 1-4.1 6.2v5.2h6.7c3.9-3.6 6-8.8 6-15.2Z"/>
    <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.6-4.9l-6.7-5.2a12.4 12.4 0 0 1-18.5-6.4H5.5v5.4A20 20 0 0 0 24 44Z"/>
    <path fill="#FBBC05" d="M12.4 27.5a12 12 0 0 1 0-7v-5.4H5.5a20 20 0 0 0 0 17.8l6.9-5.4Z"/>
    <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3l5.8-5.8A19.3 19.3 0 0 0 24 4 20 20 0 0 0 5.5 15.1l6.9 5.4A12.1 12.1 0 0 1 24 12Z"/>
  </svg> : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
    <rect width="24" height="24" rx="3" fill="#0a66c2"/>
    <path fill="#fff" d="M5 9h3v10H5zm1.5-4.5a1.75 1.75 0 1 1 0 3.5 1.75 1.75 0 0 1 0-3.5zM10 9h3v1.4c.5-.9 1.5-1.6 3-1.6 2.8 0 3.5 1.8 3.5 4.2v6h-3v-5.3c0-1.3-.2-2.3-1.6-2.3-1.3 0-1.9.9-1.9 2.2V19h-3z"/>
  </svg>;
}

export function SignInDialog({ providers, emailDelivery, previewAllowed, onClose, onSignIn }: Pick<Auth, 'providers' | 'emailDelivery' | 'previewAllowed'> & { onClose: () => void; onSignIn: (next: Auth) => void }) {
  const [provider, setProvider] = useState<Provider>();
  const [photo, setPhoto] = useState<File | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try { onSignIn(await authRequest('demo-signin', 'POST', { provider, name: data.get('name'), email: data.get('email'), photo: await photoPayload(photo) })); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title={provider === 'email' ? 'Sign in with email' : provider ? `${providerNames[provider]} preview sign-in` : 'Sign in or create account'} onClose={() => { if (!busy) onClose(); }}>
    {!provider ? <div className="auth-options">
      {emailDelivery !== 'unavailable' && <button className="button primary" onClick={() => setProvider('email')}><ProviderIcon provider="email" /> Continue with Email</button>}
      {(['google', 'linkedin'] as const).map((item) => providers[item]
        ? <a key={item} className="button outline" href={`/auth/${item}`} target={embedded ? '_blank' : undefined} rel={embedded ? 'noopener' : undefined}><ProviderIcon provider={item} /> Continue with {providerNames[item]}{embedded && ' (new tab)'}</a>
        : previewAllowed && <button key={item} className="button outline" onClick={() => setProvider(item)}><ProviderIcon provider={item} /> Continue with {providerNames[item]}</button>)}
      {!previewAllowed && emailDelivery === 'unavailable' && !providers.google && !providers.linkedin && <p>Sign-in has not been configured.</p>}
    </div> : provider === 'email' ? <EmailSignIn onBusy={setBusy} onBack={() => setProvider(undefined)} onSignIn={onSignIn} /> : <form onSubmit={submit}>
      <label>Name<input id="signin-name" name="name" autoComplete="name" required maxLength={60} /></label>
      <label>Email<input id="signin-email" name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <PhotoField label="Profile photo" photo={photo} onChange={setPhoto} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button outline" disabled={busy} onClick={() => { setProvider(undefined); setPhoto(undefined); setError(''); }}><ArrowLeft size={16} /> Back</button><button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to preview'}</button></div>
    </form>}
    {previewAllowed && (!providers.google || !providers.linkedin) && <details className="auth-setup">
      <summary>OAuth setup</summary>
      {!providers.google && <div><strong>Google</strong><code>GOOGLE_CLIENT_ID</code><code>GOOGLE_CLIENT_SECRET</code><code>/auth/google/callback</code></div>}
      {!providers.linkedin && <div><strong>LinkedIn</strong><code>LINKEDIN_CLIENT_ID</code><code>LINKEDIN_CLIENT_SECRET</code><code>/auth/linkedin/callback</code></div>}
    </details>}
  </Dialog>;
}

type EmailChallenge = { delivery: 'preview' | 'resend'; previewCode?: string; expiresInSeconds: number; resendInSeconds: number };

function EmailSignIn({ onBusy, onBack, onSignIn }: { onBusy: (value: boolean) => void; onBack: () => void; onSignIn: (next: Auth) => void }) {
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
      <button className="button outline" type="button" disabled={busy} onClick={() => {
        if (!challenge) onBack();
        else { setChallenge(undefined); setCode(''); setError(''); }
      }}><ArrowLeft size={16} /> {challenge ? 'Change email' : 'Back'}</button>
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
