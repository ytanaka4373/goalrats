import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { decodePhoto } from './checkins.mjs';

const providers = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
    pkce: true,
  },
  linkedin: {
    authorize: 'https://www.linkedin.com/oauth/v2/authorization',
    token: 'https://www.linkedin.com/oauth/v2/accessToken',
    userinfo: 'https://api.linkedin.com/v2/userinfo',
  },
};
const sessionCookie = 'goalrats_session';
const previewCookie = 'goalrats_preview';
const stateCookie = 'goalrats_oauth';
const sessionAge = 30 * 24 * 60 * 60 * 1000;
const stateAge = 10 * 60 * 1000;
const token = () => randomBytes(32).toString('base64url');
const jsonHeaders = { Accept: 'application/json' };

function origin(req) {
  if (process.env.APP_BASE_URL) return new URL(process.env.APP_BASE_URL).origin;
  const https = new URL(`https://${req.get('Host')}`).origin;
  return req.secure || req.get('X-Forwarded-Proto') === 'https' || req.get('Origin') === https
    ? https : new URL(`http://${req.get('Host')}`).origin;
}

function cookieOptions(req, name, path = '/') {
  const secure = origin(req).startsWith('https:');
  return { httpOnly: true, sameSite: secure && name !== stateCookie ? 'none' : 'lax', secure, path,
    partitioned: secure && name === previewCookie };
}

function credentials(provider) {
  const prefix = provider.toUpperCase();
  const id = process.env[`${prefix}_CLIENT_ID`]?.trim();
  const secret = process.env[`${prefix}_CLIENT_SECRET`]?.trim();
  return id && secret ? { id, secret } : null;
}

function profile(name, email) {
  if (typeof name !== 'string' || typeof email !== 'string') return null;
  name = name.trim();
  email = email.trim().toLowerCase();
  return name && name.length <= 60 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { name, email } : null;
}

function profilePhoto(picture) {
  if (typeof picture !== 'string' || picture.length > 2048) return;
  try {
    const url = new URL(picture);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* A photo is optional. */ }
}

export function mountAuth(app, { file, register, lookup }) {
  const authFile = `${file}.auth`;
  const store = existsSync(authFile) ? JSON.parse(readFileSync(authFile, 'utf8')) : { secret: token(), sessions: {} };
  function save() {
    for (const [id, session] of Object.entries(store.sessions)) if (session.expires <= Date.now()) delete store.sessions[id];
    writeFileSync(`${authFile}.tmp`, JSON.stringify(store), { mode: 0o600 });
    renameSync(`${authFile}.tmp`, authFile);
  }
  if (!existsSync(authFile)) save();
  const sign = (value) => createHmac('sha256', store.secret).update(value).digest('base64url');
  const signed = (name, value) => `${value}.${sign(`${name}:${value}`)}`;
  function verify(name, value) {
    if (!value) return;
    const [data, signature, ...rest] = value.split('.');
    if (!data || !signature || rest.length) return;
    const expected = Buffer.from(sign(`${name}:${data}`));
    const actual = Buffer.from(signature);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) return data;
  }
  function readCookie(req, name) {
    const value = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
    return verify(name, value);
  }
  function setCookie(req, res, name, value, maxAge, path) {
    res.cookie(name, signed(name, value), { ...cookieOptions(req, name, path), maxAge });
  }
  function sessionIds(req) {
    const bearer = req.get('Authorization')?.match(/^Bearer ([\w.-]+)$/i)?.[1];
    return [readCookie(req, sessionCookie), verify(sessionCookie, bearer)];
  }
  function startSession(req, res, member) {
    for (const previous of sessionIds(req)) if (previous) delete store.sessions[previous];
    const id = token();
    store.sessions[id] = { memberId: member.id, expires: Date.now() + sessionAge };
    save();
    setCookie(req, res, sessionCookie, id, sessionAge);
    return signed(sessionCookie, id);
  }
  const userOf = (member) => member ? { id: member.id, name: member.name, provider: member.account.provider, preview: member.account.preview } : null;
  const status = (res) => ({
    user: userOf(res.locals.accountMember),
    providers: { google: Boolean(credentials('google')), linkedin: Boolean(credentials('linkedin')) },
  });

  app.use((req, res, next) => {
    for (const id of sessionIds(req)) {
      const session = id && store.sessions[id];
      if (session?.expires > Date.now()) res.locals.accountMember = lookup(session.memberId);
      if (res.locals.accountMember) break;
    }
    next();
  });
  app.use('/api', (req, res, next) => {
    const source = req.get('Origin');
    const authPost = req.method === 'POST' && req.path.startsWith('/auth/');
    const accountWrite = res.locals.accountMember && !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if ((authPost || accountWrite) && ((source && source !== origin(req)) || (!source && req.get('Sec-Fetch-Site') === 'cross-site'))) {
      return res.status(403).json({ error: 'Open GoalRats directly to continue.' });
    }
    next();
  });
  app.get('/api/auth/me', (_req, res) => res.json(status(res)));
  app.post('/api/auth/demo-signin', (req, res) => {
    const { provider, name, email, photo } = req.body ?? {};
    if (!Object.hasOwn(providers, provider)) return res.status(400).json({ error: 'Choose Google or LinkedIn.' });
    if (credentials(provider)) return res.status(403).json({ error: 'Use the provider to sign in.' });
    const details = profile(name, email);
    if (!details) return res.status(400).json({ error: 'Enter a name and valid email.' });
    const image = decodePhoto(photo);
    if (photo != null && !image) return res.status(400).json({ error: 'Choose a JPG, PNG, GIF, or WebP photo up to 5 MB.' });
    const browser = readCookie(req, previewCookie) || token();
    setCookie(req, res, previewCookie, browser, sessionAge);
    const key = sign(`preview:${browser}:${provider}:${details.email}`);
    const member = register({ provider, key, preview: true }, details.name, undefined, image);
    const sessionToken = startSession(req, res, member);
    res.locals.accountMember = member;
    res.json({ ...status(res), sessionToken });
  });
  app.post('/api/auth/logout', (req, res) => {
    const active = sessionIds(req).filter((id) => id && Object.hasOwn(store.sessions, id));
    if (active.length) {
      for (const id of active) delete store.sessions[id];
      save();
    }
    res.clearCookie(sessionCookie, cookieOptions(req, sessionCookie));
    res.locals.accountMember = undefined;
    res.json(status(res));
  });

  for (const [provider, config] of Object.entries(providers)) {
    const path = `/auth/${provider}`;
    const callback = `${path}/callback`;
    app.get(path, (req, res) => {
      const client = credentials(provider);
      if (!client) return res.redirect('/?auth=unavailable');
      const state = token();
      const verifier = config.pkce ? token() : undefined;
      const redirect = origin(req) + callback;
      const data = Buffer.from(JSON.stringify({ state, verifier, redirect, expires: Date.now() + stateAge })).toString('base64url');
      setCookie(req, res, stateCookie, data, stateAge, callback);
      const url = new URL(config.authorize);
      url.search = new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: 'openid profile email', state });
      if (verifier) {
        url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
        url.searchParams.set('code_challenge_method', 'S256');
      }
      res.set('Cache-Control', 'no-store').redirect(url.href);
    });
    app.get(callback, async (req, res) => {
      const data = readCookie(req, stateCookie);
      res.clearCookie(stateCookie, cookieOptions(req, stateCookie, callback));
      res.set('Cache-Control', 'no-store');
      const client = credentials(provider);
      const fail = (reason) => {
        console.warn(`[auth] ${provider} sign-in failed: ${reason}`);
        return res.redirect('/?auth=failed');
      };
      let stage = 'callback validation';
      try {
        const saved = data && JSON.parse(Buffer.from(data, 'base64url').toString());
        if (!client || !saved || saved.expires < Date.now() || saved.state !== req.query.state ||
          saved.redirect !== origin(req) + callback || typeof req.query.code !== 'string') return fail(stage);
        stage = 'token exchange';
        const body = new URLSearchParams({ grant_type: 'authorization_code', code: req.query.code,
          redirect_uri: saved.redirect, client_id: client.id, client_secret: client.secret });
        if (saved.verifier) body.set('code_verifier', saved.verifier);
        const exchange = await fetch(config.token, { method: 'POST', headers: jsonHeaders, body, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!exchange.ok) return fail(`${stage} (HTTP ${exchange.status})`);
        const { access_token: accessToken } = await exchange.json();
        if (typeof accessToken !== 'string' || !accessToken) return fail(stage);
        stage = 'provider profile';
        const info = await fetch(config.userinfo, { headers: { ...jsonHeaders, Authorization: `Bearer ${accessToken}` }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!info.ok) return fail(`${stage} (HTTP ${info.status})`);
        const { sub, name, picture } = await info.json();
        if (typeof sub !== 'string' || !sub || sub.length > 255) return fail(stage);
        stage = 'account session';
        const displayName = typeof name === 'string' ? Array.from(name.trim()).slice(0, 60).join('') : '';
        const member = register({ provider, key: sign(`oauth:${provider}:${sub}`), preview: false }, displayName || (provider === 'google' ? 'Google member' : 'LinkedIn member'), profilePhoto(picture));
        startSession(req, res, member);
        res.redirect('/?group=home');
      } catch {
        fail(stage);
      }
    });
  }
}
