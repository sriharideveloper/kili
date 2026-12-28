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

const COMPANY_KEY = 'kili_active_company_v1';

export function getActiveCompanyId(): string {
  try {
    return localStorage.getItem(COMPANY_KEY) || 'main';
  } catch {
    return 'main';
  }
}

export function setActiveCompanyId(id: string): void {
  try {
    localStorage.setItem(COMPANY_KEY, id || 'main');
  } catch {
    // ignore
  }
}

export interface CompanyInfo {
  id: string;
  name: string;
  industry: string;
  createdAt?: string;
}

function headers(json = true): Record<string, string> {
  const h: Record<string, string> = { 'x-company-id': getActiveCompanyId() };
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

export interface QuotaStatus {
  active: boolean;
  daysLeft: number;
  endsAt: string;
  dailyLimit: number;
  used: number;
  remaining: number;
}

export async function fetchQuota(): Promise<QuotaStatus | null> {
  try {
    const res = await fetch('/api/quota', { credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as QuotaStatus;
  } catch {
    return null;
  }
}

export async function fetchCompanies(): Promise<CompanyInfo[]> {
  try {
    const res = await fetch('/api/companies', { credentials: 'include' });
    if (!res.ok) return [{ id: 'main', name: 'My Business', industry: 'SMB' }];
    const data = (await res.json()) as { companies?: CompanyInfo[] };
    return Array.isArray(data.companies) && data.companies.length > 0
      ? data.companies
      : [{ id: 'main', name: 'My Business', industry: 'SMB' }];
  } catch {
    return [{ id: 'main', name: 'My Business', industry: 'SMB' }];
  }
}

export async function createCompany(name: string, industry = 'SMB'): Promise<CompanyInfo[] | null> {
  const res = await fetch('/api/companies', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, industry }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { companies?: CompanyInfo[] };
  return data.companies || null;
}

export async function deleteCompany(id: string): Promise<CompanyInfo[] | null> {
  const res = await fetch(`/api/companies/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { companies?: CompanyInfo[] };
  return data.companies || null;
}
