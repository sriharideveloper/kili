import type { LanguageCode } from '../types';
import { getSessionApiKey } from './sarvam';

export interface DbRecord {
  id: string;
  item: string;
  type: string;
  amount: number;
  cost: number;
  waste: number;
  status: string;
  days_due: number;
  est_hours?: number;
  actual_hours?: number;
  note?: string;
  source?: string;
  createdAt?: string;
}

export interface DbSummary {
  count: number;
  revenue: number;
  cost: number;
  net: number;
  waste: number;
  overdue: number;
  overdueCount: number;
}

export interface DbScanEntry {
  id: string;
  ts: string;
  headline: string;
  shopStatus: string;
  healthPct: number | null;
  overdue: number;
  flawCount: number;
  hasCamera: boolean;
}

export interface WhatsAppMsg {
  id: string;
  ts: string;
  direction: 'in' | 'out';
  kind: 'text' | 'voice' | 'doc';
  from: string;
  text: string;
  action?: string | null;
  recordId?: string | null;
  mediaLabel?: string | null;
}

export interface DbState {
  storage: { mode: string; label: string; persistentCloud: boolean };
  updatedAt: string;
  profile: {
    name: string;
    ownerName?: string;
    whatsappNumber?: string;
    industry: string;
    tone: string;
    policy: string;
    language?: string;
  };
  records: DbRecord[];
  summary: DbSummary;
  scans: DbScanEntry[];
  flawStates: Record<string, { status: string; recoveredAmount: number }>;
  recoveredTotal: number;
  whatsappMessages: WhatsAppMsg[];
  tokenStats: {
    totalScans: number;
    cacheHits: number;
    estimatedTokensSaved: number;
    estimatedInrSaved: number;
  };
}

function headers(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  const k = getSessionApiKey();
  if (k) h['x-sarvam-key'] = k;
  return h;
}

export async function fetchDbState(): Promise<DbState | null> {
  try {
    const res = await fetch('/api/db/state', { credentials: 'include', headers: headers(false) });
    if (!res.ok) return null;
    return (await res.json()) as DbState;
  } catch {
    return null;
  }
}

export async function dbSaveProfile(patch: Partial<DbState['profile']>): Promise<boolean> {
  const res = await fetch('/api/db/profile', {
    method: 'PUT',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify(patch),
  });
  return res.ok;
}

export async function dbAddRecord(rec: Partial<DbRecord>): Promise<boolean> {
  const res = await fetch('/api/db/records', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify(rec),
  });
  return res.ok;
}

export async function dbBulkImport(records: Array<Record<string, string | number>>, replace = false): Promise<boolean> {
  const res = await fetch('/api/db/records/bulk', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify({ records, replace }),
  });
  return res.ok;
}

export async function dbUpdateRecord(id: string, patch: Partial<DbRecord>): Promise<boolean> {
  const res = await fetch(`/api/db/records/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify(patch),
  });
  return res.ok;
}

export async function dbDeleteRecord(id: string): Promise<boolean> {
  const res = await fetch(`/api/db/records/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: headers(false),
  });
  return res.ok;
}

export async function dbSetFlawStatus(key: string, status: 'open' | 'resolved' | 'snoozed', recoveredAmount = 0): Promise<boolean> {
  const res = await fetch('/api/db/flaw', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify({ key, status, recoveredAmount }),
  });
  return res.ok;
}

export async function dbSeedPreset(presetId: 'shop' | 'freelance'): Promise<DbState | null> {
  const res = await fetch('/api/db/seed', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify({ presetId }),
  });
  if (!res.ok) return null;
  return (await res.json()) as DbState;
}

export async function dbReset(): Promise<DbState | null> {
  const res = await fetch('/api/db/reset', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: '{}',
  });
  if (!res.ok) return null;
  return (await res.json()) as DbState;
}

export async function sendWhatsAppBridge(payload: {
  text?: string;
  audioBase64?: string;
  audioMime?: string;
  imageBase64?: string;
  language: LanguageCode;
}): Promise<{ ok: boolean; reply: string; mode?: string; transcript?: string; savedRecord?: DbRecord | null }> {
  const res = await fetch('/api/whatsapp/send', {
    method: 'POST',
    credentials: 'include',
    headers: headers(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reply?: string;
    mode?: string;
    transcript?: string;
    savedRecord?: DbRecord | null;
    error?: string;
  };
  return {
    ok: res.ok && Boolean(data.ok),
    reply: data.reply || data.error || 'Could not process message.',
    mode: data.mode,
    transcript: data.transcript,
    savedRecord: data.savedRecord,
  };
}

export async function fetchWhatsAppStatus(): Promise<{ webhookPath: string; metaConfigured: boolean; simulatorReady: boolean }> {
  try {
    const res = await fetch('/api/whatsapp/status', { headers: headers(false) });
    if (!res.ok) throw new Error('err');
    return await res.json();
  } catch {
    return { webhookPath: '/api/whatsapp/webhook', metaConfigured: false, simulatorReady: true };
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  provider: string;
}

export interface AuthMe {
  authenticated: boolean;
  user: AuthUser | null;
  googleClientId: string | null;
  emailProviderConfigured: boolean;
}

export async function fetchAuthMe(): Promise<AuthMe> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'include' });
    if (!res.ok) throw new Error('err');
    return (await res.json()) as AuthMe;
  } catch {
    return { authenticated: false, user: null, googleClientId: null, emailProviderConfigured: false };
  }
}

export async function startEmailAuth(email: string): Promise<{ ok: boolean; demoCode?: string; error?: string }> {
  const res = await fetch('/api/auth/email/start', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; demoCode?: string; error?: string };
}

export async function verifyEmailAuth(email: string, code: string, name?: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch('/api/auth/email/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code, name }),
  });
  return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; user?: AuthUser; error?: string };
}

export async function signInGoogle(credential: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch('/api/auth/google', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; user?: AuthUser; error?: string };
}

export async function logoutAuth(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
}
