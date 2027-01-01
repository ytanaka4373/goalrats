import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { decodePhoto, photoError } from './checkins.mjs';
import { origin, publicMode } from './security.mjs';

const sessionCookie = 'goalrats_session';
const previewCookie = 'goalrats_preview';
const sessionAge = 30 * 24 * 60 * 60 * 1000;
const codeAge = 10 * 60 * 1000;
const resendDelay = 60_000;
const deliveryWindow = 60 * 60 * 1000;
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


function emailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return { apiKey, from, delivery: apiKey && from ? 'resend' : apiKey || from || publicMode() ? 'unavailable' : 'preview' };
}


export function initializeAuth(existing) {
  if (existing?.emailCodes && existing?.emailDeliveries) return existing;
  return { secret: token(), sessions: {}, emailCodes: {}, emailDeliveries: [], ...existing };
}

export function mountAuth(app, { storage, register, lookup, previewAdmin }) {
  const authSecret = storage.authSecret ?? storage.get('auth').secret;
  const authStore = () => storage.get('auth');
  function save() {
    const store = authStore();
    const now = Date.now();
    for (const [id, session] of Object.entries(store.sessions)) if (session.expires <= now) delete store.sessions[id];
    for (const [key, entry] of Object.entries(store.emailCodes)) {
      entry.sends = entry.sends.filter((time) => time > now - deliveryWindow);
      if (entry.challenge?.expires <= now) delete entry.challenge;
      if (!entry.sends.length) delete store.emailCodes[key];
    }
    store.emailDeliveries = store.emailDeliveries.filter((time) => time > now - deliveryWindow);
    storage.set('auth', store);
  }
  const sign = (value) => createHmac('sha256', authSecret).update(value).digest('base64url');
  const adminKeys = new Set(['yuki.tnak@gmail.com', ...(process.env.ADMIN_EMAILS ?? '').split(',')]
    .map(emailAddress).filter(Boolean).map((email) => sign(`email-account:resend::${email}`)));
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
    emailDelivery: emailConfig().delivery,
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
  app.post('/api/auth/email/request-code', async (req, res) => {
    const store = authStore();
    const email = emailAddress(req.body?.email);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!email || name.length > 60) return res.status(400).json({ error: 'Enter a valid email and an optional name up to 60 characters.' });
    const { apiKey, from, delivery } = emailConfig();
    if (delivery === 'unavailable') return res.status(503).json({ error: 'Email sign-in is temporarily unavailable.' });
    const existingBrowser = delivery === 'preview' && readCookie(req, previewCookie);
    const browser = delivery === 'preview' ? existingBrowser || token() : '';
    const key = sign(`email-account:${delivery}:${browser}:${email}`);
    const now = Date.now();
    const entry = store.emailCodes[key] ?? { sends: [] };
    const limited = (message, time) => res.set('Retry-After', String(Math.max(1, Math.ceil((time - now) / 1000)))).status(429).json({ error: message });
    const sends = entry.sends.filter((time) => time > now - deliveryWindow);
    if (sends.at(-1) > now - resendDelay) return limited('Wait one minute before requesting another code.', sends.at(-1) + resendDelay);
    if (sends.length >= 5) return limited('Too many codes requested. Try again later.', sends[0] + deliveryWindow);
    const deliveries = store.emailDeliveries.filter((time) => time > now - deliveryWindow);
    if (deliveries.length >= 120) return limited('Too many codes requested. Try again later.', deliveries[0] + deliveryWindow);
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const nonce = token();
    const challenge = { nonce, digest: sign(`email-code:${key}:${nonce}:${code}`), expires: now + codeAge, attempts: 5, name };
    store.emailCodes[key] = { sends: [...sends, now], challenge };
    store.emailDeliveries = [...deliveries, now];
    save();
    if (delivery === 'resend') {
      try {
        const reply = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [email], subject: 'Your GoalRats sign-in code', text: `Your GoalRats sign-in code is ${code}. It expires in 10 minutes. If you didn’t request a code, ignore this email.` }),
          redirect: 'error', signal: AbortSignal.timeout(10_000),
        });
        if (!reply.ok) throw new Error('Email delivery failed.');
      } catch {
        const current = store.emailCodes[key];
        if (current?.challenge === challenge) { delete current.challenge; save(); }
        console.warn('[auth] Email code delivery failed.');
        return res.status(503).json({ error: 'Could not send a code. Try again in a minute.' });
      }
    } else {
      setCookie(req, res, previewCookie, browser, sessionAge);
    }
    res.json({ sent: true, delivery, expiresInSeconds: codeAge / 1000, resendInSeconds: resendDelay / 1000,
      ...(delivery === 'preview' ? { previewCode: code } : {}) });
  });
  app.post('/api/auth/email/verify-code', (req, res) => {
    const store = authStore();
    const { code, photo } = req.body ?? {};
    const email = emailAddress(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Enter a valid email address.' });
    const { delivery } = emailConfig();
    if (delivery === 'unavailable') return res.status(503).json({ error: 'Email sign-in is temporarily unavailable.' });
    const browser = delivery === 'preview' ? readCookie(req, previewCookie) : '';
    const key = sign(`email-account:${delivery}:${browser}:${email}`);
    const entry = store.emailCodes[key];
    const challenge = entry?.challenge;
    if (!challenge || challenge.expires <= Date.now()) {
      if (challenge) { delete entry.challenge; save(); }
      return res.status(400).json({ error: 'Code expired or unavailable. Request a new code.' });
    }
    const guess = typeof code === 'string' && /^\d{6}$/.test(code) ? sign(`email-code:${key}:${challenge.nonce}:${code}`) : '';
    if (!guess || !timingSafeEqual(Buffer.from(guess), Buffer.from(challenge.digest))) {
      challenge.attempts--;
      if (!challenge.attempts) delete entry.challenge;
      save();
      return res.status(400).json({ error: challenge.attempts ? 'Incorrect code. Try again.' : 'Too many incorrect codes. Request a new code.' });
    }
    const image = decodePhoto(photo);
    if (photo != null && !image) return res.status(400).json({ error: photoError() });
    const name = challenge.name || (typeof req.body?.name === 'string' ? req.body.name.trim() : '');
    if (name.length > 60) return res.status(400).json({ error: 'Enter a name up to 60 characters.' });
    delete entry.challenge;
    save();
    const member = register({ provider: 'email', key, preview: delivery === 'preview' }, name || 'GoalRats member', image);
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
