/**
 * kili · One-Tap Google & Email Auth (server/auth.mjs)
 * Zero-dependency secure session auth using HMAC-SHA256 signed HttpOnly cookies:
 *  - Google One-Tap / Sign-In with Google (verifies ID token via Google tokeninfo when GOOGLE_CLIENT_ID is set)
 *  - Passwordless Email 6-digit OTP (sends via Resend if RESEND_API_KEY is set, or returns instant demo code when unconfigured)
 *  - Open-source / Guest safe: unauthenticated requests fall back cleanly to tenant 'default'
 */
import { Redis } from '@upstash/redis';
import crypto from 'node:crypto';

const COOKIE_NAME = 'kili_session';
const SECRET =
  process.env.SESSION_SECRET ||
  crypto
    .createHash('sha256')
    .update(`kili-auth:${process.env.SARVAM_API_KEY || 'local-dev-secret-change-in-prod'}`)
    .digest('hex');

const otpStore = new Map(); // local fallback: email -> { code, exp }

function getAuthRedis() {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

async function saveOtp(email, code) {
  const r = getAuthRedis();
  if (r) {
    await r.set(`kili_otp:${email}`, code, { ex: 600 });
    return;
  }
  otpStore.set(email, { code, exp: Date.now() + 10 * 60 * 1000 });
}

async function consumeOtp(email, code) {
  const r = getAuthRedis();
  if (r) {
    const stored = await r.get(`kili_otp:${email}`);
    if (stored && String(stored) === String(code)) {
      await r.del(`kili_otp:${email}`);
      return true;
    }
    return false;
  }
  const stored = otpStore.get(email);
  if (!stored || Date.now() > stored.exp || stored.code !== code) return false;
  otpStore.delete(email);
  return true;
}

function b64url(str) {
  return Buffer.from(str).toString('base64url');
}

function sign(payloadB64) {
  return crypto.createHmac('sha256', SECRET).update(payloadB64).digest('base64url');
}

export function userIdFromEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return 'default';
  return `u_${crypto.createHash('sha256').update(norm).digest('hex').slice(0, 14)}`;
}

export function createSessionToken(user) {
  const data = {
    id: user.id,
    email: user.email,
    name: user.name || user.email.split('@')[0],
    provider: user.provider || 'email',
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  };
  const payload = b64url(JSON.stringify(data));
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!data?.exp || Date.now() > Number(data.exp)) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  });
  return out;
}

export function getAuthUser(req) {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearer || cookies[COOKIE_NAME] || '';
  return verifySessionToken(token);
}

export function getTenantId(req) {
  const user = getAuthUser(req);
  return user?.id || 'default';
}

function setSessionCookie(res, token) {
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}${secure}`,
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

async function sendOtpEmail(email, code) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || 'kili <onboarding@resend.dev>',
        to: [email],
        subject: `Your kili sign-in code: ${code}`,
        html: `<div style="font-family:sans-serif;max-width:420px;margin:24px auto;padding:20px;border:1px solid #d6deda"><h2>Sign in to kili</h2><p>Your one-tap code is:</p><div style="font-size:32px;font-weight:700;letter-spacing:6px;padding:12px;background:#f4f7f5">${code}</div><p style="color:#666;font-size:12px">Valid for 10 minutes.</p></div>`,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function handleAuthRequest(req, res, url, readJson, sendJson) {
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    const user = getAuthUser(req);
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user: user ? { id: user.id, email: user.email, name: user.name, provider: user.provider } : null,
      googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim() || null,
      emailProviderConfigured: Boolean(process.env.RESEND_API_KEY),
    });
    return true;
  }

  // Step 1: Send 6-digit email code (or instant dev/demo code if RESEND_API_KEY not set)
  if (url.pathname === '/api/auth/email/start' && req.method === 'POST') {
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(res, 400, { error: 'Enter a valid email address.' });
      return true;
    }
    const code = String(crypto.randomInt(100000, 999999));
    await saveOtp(email, code);
    const sent = await sendOtpEmail(email, code);
    sendJson(res, 200, {
      ok: true,
      email,
      sentByEmail: sent,
      // When no mail provider is configured, surface code cleanly so one-tap sign-in works everywhere
      demoCode: sent ? undefined : code,
    });
    return true;
  }

  // Step 2: Verify code -> issue HttpOnly session cookie
  if (url.pathname === '/api/auth/email/verify' && req.method === 'POST') {
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const name = String(body.name || '').trim().slice(0, 48);
    const valid = await consumeOtp(email, code);
    if (!valid) {
      sendJson(res, 401, { error: 'Invalid or expired code.' });
      return true;
    }
    const user = { id: userIdFromEmail(email), email, name: name || email.split('@')[0], provider: 'email' };
    const token = createSessionToken(user);
    setSessionCookie(res, token);
    sendJson(res, 200, { ok: true, user });
    return true;
  }

  // One-Tap Google Sign-In (verifies ID token with Google tokeninfo endpoint)
  if (url.pathname === '/api/auth/google' && req.method === 'POST') {
    const body = await readJson(req);
    const credential = String(body.credential || '').trim();
    if (!credential) {
      sendJson(res, 400, { error: 'Missing Google credential token.' });
      return true;
    }
    try {
      const verify = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      const info = await verify.json().catch(() => ({}));
      const expectedAud = (process.env.GOOGLE_CLIENT_ID || '').trim();
      if (!verify.ok || !info.email || info.email_verified === 'false') {
        sendJson(res, 401, { error: 'Google token verification failed.' });
        return true;
      }
      if (expectedAud && info.aud !== expectedAud) {
        sendJson(res, 401, { error: 'Google client mismatch.' });
        return true;
      }
      const user = {
        id: userIdFromEmail(info.email),
        email: String(info.email).toLowerCase(),
        name: String(info.name || info.email.split('@')[0]).slice(0, 48),
        provider: 'google',
      };
      const token = createSessionToken(user);
      setSessionCookie(res, token);
      sendJson(res, 200, { ok: true, user });
    } catch {
      sendJson(res, 502, { error: 'Could not verify Google token right now.' });
    }
    return true;
  }

  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}
