import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decodePhoto, photoError } from './checkins.mjs';
import { origin, publicMode } from './security.mjs';

const sessionCookie = 'goalrats_session';
const previewCookie = 'goalrats_preview';
const sessionAge = 30 * 24 * 60 * 60 * 1000;
const token = () => randomBytes(32).toString('base64url');

function cookieOptions(req, name) {
  const secure = origin(req).startsWith('https:');
  return { httpOnly: true, sameSite: secure && !publicMode() ? 'none' : 'lax', secure, path: '/',
    partitioned: secure && name === previewCookie };
}

function emailAddress(email) {
  if (typeof email !== 'string') return;
  const normalized = email.trim().toLowerCase();
  if (normalized.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(normalized)) return normalized;
}

export function initializeAuth(existing) {
  if (existing?.secret && existing?.sessions) return existing;
  return { secret: token(), sessions: {}, ...existing };
}

export function mountAuth(app, { storage, register, lookup, previewAdmin }) {
  const authSecret = storage.authSecret ?? storage.get('auth').secret;
  const authStore = () => storage.get('auth');
  function save() {
    const store = authStore();
    const now = Date.now();
    for (const [id, session] of Object.entries(store.sessions)) if (session.expires <= now) delete store.sessions[id];
    storage.set('auth', store);
  }
  const sign = (value) => createHmac('sha256', authSecret).update(value).digest('base64url');
  const adminKeys = new Set(['yuki.tnak@gmail.com', ...(process.env.ADMIN_EMAILS ?? '').split(',')]
    .map(emailAddress).filter(Boolean).flatMap((email) => [
      sign(`email-account:direct::${email}`),
      sign(`email-account:resend::${email}`),
    ]));
  const isAdmin = (member) => Boolean(member?.account?.provider === 'email' && !member.account.preview && adminKeys.has(member.account.key));
  const canAdmin = (req, res) => {
    const member = res.locals.accountMember;
    return member ? isAdmin(member) : process.env.ALLOW_PREVIEW_AUTH === 'true' && previewAdmin(req.get('X-Wishbook-Member'));
  };
  const sessionSecret = process.env.SESSION_SECRET || authSecret;
  if (Buffer.byteLength(sessionSecret) < 32) throw new Error('SESSION_SECRET must be at least 32 bytes.');
  const signCookie = (name, value) => createHmac('sha256', name === previewCookie ? authSecret : sessionSecret).update(`${name}:${value}`).digest('base64url');
  const signed = (name, value) => `${value}.${signCookie(name, value)}`;
  function verify(name, value) {
    if (!value) return;
    const [data, signature, ...rest] = value.split('.');
    if (!data || !signature || rest.length) return;
    const expected = Buffer.from(signCookie(name, data));
    const actual = Buffer.from(signature);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) return data;
  }
  function readCookie(req, name) {
    const value = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
    return verify(name, value);
  }
  function setCookie(req, res, name, value, maxAge) {
    res.cookie(name, signed(name, value), { ...cookieOptions(req, name), maxAge });
  }
  function sessionIds(req) {
    const bearer = !publicMode() && req.get('Authorization')?.match(/^Bearer ([\w.-]+)$/i)?.[1];
    return [readCookie(req, sessionCookie), verify(sessionCookie, bearer)];
  }
  function startSession(req, res, member) {
    const store = authStore();
    for (const previous of sessionIds(req)) if (previous) delete store.sessions[previous];
    const id = token();
    store.sessions[id] = { memberId: member.id, expires: Date.now() + sessionAge };
    save();
    setCookie(req, res, sessionCookie, id, sessionAge);
    return publicMode() ? undefined : signed(sessionCookie, id);
  }
  const userOf = (member) => member ? { id: member.id, name: member.name, provider: member.account.provider, preview: member.account.preview } : null;
  const status = (req, res) => ({
    user: userOf(res.locals.accountMember),
    emailDelivery: 'direct',
    previewAllowed: !publicMode(),
    isAdmin: canAdmin(req, res),
  });

  app.use((req, res, next) => {
    if (!/^\/(?:api|uploads)(?:\/|$)/i.test(req.path)) return next();
    const store = authStore();
    for (const id of sessionIds(req)) {
      const session = id && store.sessions[id];
      const member = session?.expires > Date.now() ? lookup(session.memberId) : undefined;
      if (member && (!publicMode() || !member.account.preview)) res.locals.accountMember = member;
      if (res.locals.accountMember) break;
    }
    next();
  });
  app.get('/api/auth/me', (req, res) => res.json(status(req, res)));
  app.post('/api/auth/email/signin', (req, res) => {
    const email = emailAddress(req.body?.email);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!email || name.length > 60) return res.status(400).json({ error: 'Enter a valid email and an optional name up to 60 characters.' });
    const image = decodePhoto(req.body?.photo);
    if (req.body?.photo != null && !image) return res.status(400).json({ error: photoError() });
    const key = sign(`email-account:direct::${email}`);
    const member = register({ provider: 'email', key, preview: false }, name || email.split('@')[0] || 'GoalRats member', image);
    const sessionToken = startSession(req, res, member);
    res.locals.accountMember = member;
    res.json({ ...status(req, res), sessionToken });
  });
  app.post('/api/auth/logout', (req, res) => {
    const store = authStore();
    const active = sessionIds(req).filter((id) => id && Object.hasOwn(store.sessions, id));
    if (active.length) {
      for (const id of active) delete store.sessions[id];
      save();
    }
    res.clearCookie(sessionCookie, cookieOptions(req, sessionCookie));
    res.locals.accountMember = undefined;
    res.json(status(req, res));
  });
  return canAdmin;
}
