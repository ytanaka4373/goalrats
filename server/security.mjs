import { isIP } from 'node:net';

export const publicMode = () => process.env.NODE_ENV === 'production' && process.env.ALLOW_PREVIEW_AUTH !== 'true';
const safe = (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
const minute = 60_000;
const goalPhotoRequest = (req) => (
  (req.method === 'POST' && /^\/api\/goals\/?$/i.test(req.path)) ||
  (req.method === 'PATCH' && /^\/api\/goals\/[^/]+\/?$/i.test(req.path))
);
export const uploadRequest = (req) => (
  goalPhotoRequest(req) ||
  (req.method === 'POST' && /^\/api\/(?:checkins(?:\/quick)?|groups|auth\/email\/signup)\/?$/i.test(req.path)) ||
  (req.method === 'PATCH' && /^\/api\/(?:profile|groups\/[^/]+)\/?$/i.test(req.path))
);

export function origin(req) {
  if (process.env.APP_BASE_URL) return new URL(process.env.APP_BASE_URL).origin;
  return new URL(`${process.env.VERCEL === '1' ? 'https' : req.protocol}://${req.get('Host')}`).origin;
}

function limiter(max, window) {
  const ips = new Map();
  let sweep = 0;
  return (req, res) => {
    const now = Date.now();
    if (now >= sweep) {
      for (const [ip, bucket] of ips) if (bucket.until <= now) ips.delete(ip);
      sweep = now + minute;
    }
    const ip = isIP(req.ip) ? req.ip.replace(/^::ffff:/, '') : 'unknown';
    let bucket = ips.get(ip);
    if ((!bucket || bucket.until <= now) && ips.size < 10_000) {
      bucket = { until: now + window, count: 0 };
      ips.set(ip, bucket);
    }
    if (bucket && ++bucket.count <= max) return true;
    res.set('Retry-After', String(Math.max(1, Math.ceil(((bucket?.until ?? sweep) - now) / 1000))))
      .status(429).json({ error: 'Too many requests. Try again later.' });
    return false;
  };
}

export function mountSecurity(app) {
  const hops = Number(process.env.TRUST_PROXY_HOPS || (process.env.VERCEL === '1' ? 1 : 0));
  if (!Number.isSafeInteger(hops) || hops < 0 || hops > 10) throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 10.');
  app.disable('x-powered-by');
  app.set('trust proxy', hops);
  const auth = limiter(45, minute);
  const writes = limiter(90, minute);
  const uploads = limiter(20, minute);
  app.use((req, res, next) => {
    const frames = publicMode() ? "'none'" : "'self' https://app.devin.ai";
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data: https:; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors ${frames}`,
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (publicMode()) res.set('X-Frame-Options', 'DENY');
    if (req.secure || origin(req).startsWith('https:')) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (/^\/api(?:\/|$)/i.test(req.path)) res.set('Cache-Control', 'no-store');
    if (/^\/api(?:\/|$)/i.test(req.path) && !safe(req)) {
      const source = req.get('Origin');
      if (source ? source !== origin(req) : ['cross-site', 'same-site'].includes(req.get('Sec-Fetch-Site'))) {
        return res.status(403).json({ error: 'Open GoalRats directly to continue.' });
      }
      if (!writes(req, res)) return;
    }
    if (/^\/api\/auth(?:\/|$)/i.test(req.path) && !safe(req) && !auth(req, res)) return;
    if (uploadRequest(req) && !goalPhotoRequest(req) && !uploads(req, res)) return;
    next();
  });
  return (req, res, next) => {
    if (!goalPhotoRequest(req) || req.body?.photo == null || uploads(req, res)) next();
  };
}
