/**
 * kili · 10-Day Free Sarvam Launch Window & Per-User Daily Quota (server/quota.mjs)
 *
 * Rules:
 *  - Users supplying their own `x-sarvam-key` header -> UNLIMITED forever (100% BYOK, bypasses window & quota).
 *  - Free users (no `x-sarvam-key`) during the 10-day launch window -> capped at FREE_DAILY_AI_LIMIT (default 15/day/account) via hosted SARVAM_API_KEY.
 *  - After FREE_TRIAL_END_ISO (default 2027-01-07T18:29:59Z = 10 days from 2026-12-28) -> returns HTTP 402 asking user to add their own Sarvam API key.
 *  - Backed atomically by Upstash Redis when configured, with an in-memory fallback for local dev.
 */
import { Redis } from '@upstash/redis';

const DEFAULT_TRIAL_END_ISO = '2027-01-07T13:30:00.000Z'; // 10 days from Dec 28, 2026
const DEFAULT_DAILY_LIMIT = 15;

const memQuota = new Map();

function getQuotaRedis() {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

function todayKey() {
  // IST date boundary so limits reset cleanly at midnight for Indian business owners
  const now = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

export function getTrialStatus() {
  const endsAtStr = (process.env.FREE_TRIAL_END_ISO || DEFAULT_TRIAL_END_ISO).trim();
  const endsMs = Date.parse(endsAtStr) || Date.parse(DEFAULT_TRIAL_END_ISO);
  const remainingMs = endsMs - Date.now();
  const daysLeft = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  const dailyLimit = Math.max(1, Number(process.env.FREE_DAILY_AI_LIMIT) || DEFAULT_DAILY_LIMIT);
  return {
    active: remainingMs > 0,
    daysLeft,
    endsAt: new Date(endsMs).toISOString(),
    dailyLimit,
  };
}

export async function getUserQuota(userId) {
  const trial = getTrialStatus();
  const key = `kili_quota:${userId}:${todayKey()}`;
  let used = 0;
  const r = getQuotaRedis();
  if (r) {
    try {
      used = Number((await r.get(key)) || 0);
    } catch {
      used = Number(memQuota.get(key) || 0);
    }
  } else {
    used = Number(memQuota.get(key) || 0);
  }
  return {
    ...trial,
    used,
    remaining: trial.active ? Math.max(0, trial.dailyLimit - used) : 0,
  };
}

/**
 * Checks & increments free-tier usage when user is NOT providing their own x-sarvam-key.
 * Returns { allowed: true, byok: true|false, quota? } or { allowed: false, status, error, needsByok: true }.
 */
export async function checkAndConsumeSarvamQuota({ req, userId, weight = 1 }) {
  const userHeaderKey = req.headers['x-sarvam-key'];
  if (typeof userHeaderKey === 'string' && userHeaderKey.trim().length > 8) {
    return { allowed: true, byok: true };
  }

  // Local self-hosted BYOK (non-Vercel) uses the owner's own .env key — never cap the owner!
  if (!process.env.VERCEL) {
    return { allowed: true, byok: true };
  }

  const trial = getTrialStatus();
  if (!trial.active) {
    return {
      allowed: false,
      status: 402,
      needsByok: true,
      error: 'The 10-day free Sarvam launch window has ended. Paste your own Sarvam API key in Settings to keep using kili unlimited (100% BYOK).',
    };
  }

  const key = `kili_quota:${userId}:${todayKey()}`;
  let nextCount = 0;
  const r = getQuotaRedis();
  if (r) {
    try {
      nextCount = Number(await r.incrby(key, weight));
      if (nextCount <= weight) await r.expire(key, 36 * 3600);
    } catch {
      nextCount = Number(memQuota.get(key) || 0) + weight;
      memQuota.set(key, nextCount);
    }
  } else {
    nextCount = Number(memQuota.get(key) || 0) + weight;
    memQuota.set(key, nextCount);
  }

  if (nextCount > trial.dailyLimit) {
    return {
      allowed: false,
      status: 429,
      needsByok: true,
      error: `Daily free limit reached (${trial.dailyLimit}/${trial.dailyLimit} today). Add your own Sarvam API key in Settings for unlimited use, or come back tomorrow.`,
      quota: { ...trial, used: trial.dailyLimit, remaining: 0 },
    };
  }

  return {
    allowed: true,
    byok: false,
    quota: { ...trial, used: nextCount, remaining: Math.max(0, trial.dailyLimit - nextCount) },
  };
}
