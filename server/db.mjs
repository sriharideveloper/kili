/**
 * kili · Dual-Mode Persistent Database (server/db.mjs)
 *
 * Works EVERYWHERE with zero external setup:
 *  - Cloud (Vercel / Production): auto-uses Upstash Redis REST or Supabase REST if env vars exist (zero npm deps!).
 *  - Local / Open-Source (BYOK): atomic JSON file store at agent_workspace/.kili_db.json (or /tmp/.kili_db.json on read-only serverless).
 *
 * Collections: profile, records[], scans[], flawStates{}, whatsappMessages[], tokenStats{}, cache{}
 */
import { getTenantId } from './auth.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DIR = path.resolve(__dirname, '..', 'agent_workspace');
const LOCAL_FILE = path.join(LOCAL_DIR, '.kili_db.json');
const TMP_FILE = '/tmp/.kili_db.json';

function hasUpstash() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function hasSupabase() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getStorageMode() {
  if (hasSupabase()) return { mode: 'supabase', label: 'Supabase Cloud DB', persistentCloud: true };
  if (hasUpstash()) return { mode: 'upstash', label: 'Upstash Redis Cloud', persistentCloud: true };
  if (process.env.VERCEL) return { mode: 'serverless_tmp', label: 'Session DB (add Supabase/Upstash for cloud sync)', persistentCloud: false };
  return { mode: 'local_file', label: 'Local Disk DB (.kili_db.json)', persistentCloud: true };
}

function emptyDb() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    profile: {
      name: 'My Business',
      ownerName: '',
      whatsappNumber: '',
      industry: 'Retail / Service SMB',
      tone: 'firm yet polite',
      policy: 'Net-15 terms, keep margin above 25%, track daily waste',
      language: 'en-IN',
    },
    records: [],
    scans: [],
    flawStates: {},
    whatsappMessages: [],
    tokenStats: {
      totalScans: 0,
      cacheHits: 0,
      estimatedTokensSaved: 0,
      estimatedInrSaved: 0,
      lastSavedAt: null,
    },
    cache: {},
  };
}

export const SAMPLE_PRESETS = {
  shop: {
    profile: {
      name: 'Malabar Roast & Co.',
      industry: 'Cafe, Roastery & Gifting',
      tone: 'firm yet polite',
      policy: 'Net-15 B2B terms, min 28% SKU margin, waste under ₹1,500/wk',
    },
    records: [
      { item: 'Zenith Hospitality (INV-118)', type: 'invoice', amount: 185000, cost: 112000, status: 'overdue', days_due: 42, waste: 0 },
      { item: 'Cafe Bloom Koramangala (INV-124)', type: 'invoice', amount: 48500, cost: 31000, status: 'overdue', days_due: 26, waste: 0 },
      { item: 'Cold Brew 250ml Can (SKU-04)', type: 'sku', amount: 92000, cost: 81800, status: 'paid', days_due: 0, waste: 6400 },
      { item: 'Estate Pour-Over 250g', type: 'sku', amount: 164000, cost: 92000, status: 'paid', days_due: 0, waste: 1100 },
      { item: 'Milk & Pastry Counter', type: 'daily_ops', amount: 74000, cost: 52500, status: 'paid', days_due: 0, waste: 9200 },
      { item: 'Ahmedabad PackPro Boxes', type: 'vendor', amount: 0, cost: 64310, status: 'pending', days_due: 0, waste: 0 },
      { item: 'Corporate Diwali Hampers', type: 'b2b_order', amount: 240000, cost: 148000, status: 'paid', days_due: 0, waste: 2800 },
      { item: 'Swiggy Channel (after 24% fee)', type: 'channel', amount: 88000, cost: 77400, status: 'paid', days_due: 0, waste: 0 },
      { item: 'Espresso Machine Descale', type: 'maintenance', amount: 0, cost: 8500, status: 'pending', days_due: 19, waste: 0 },
      { item: 'Subscription Club (Monthly)', type: 'recurring', amount: 132000, cost: 66000, status: 'paid', days_due: 0, waste: 0 },
    ],
  },
  freelance: {
    profile: {
      name: 'Studio Kili Digital',
      industry: 'Design, Web & Growth Freelance Studio',
      tone: 'sharp consultative',
      policy: '50% advance, Net-7 balance, max 10% scope buffer',
    },
    records: [
      { item: 'NovaFin Landing Redesign', type: 'project', amount: 110000, cost: 42000, status: 'overdue', days_due: 31, waste: 0, est_hours: 40, actual_hours: 58 },
      { item: 'Kaveri Foods Shopify Fix', type: 'project', amount: 65000, cost: 24000, status: 'overdue', days_due: 19, waste: 0, est_hours: 22, actual_hours: 24 },
      { item: 'Apex Gym Monthly Retainer', type: 'retainer', amount: 45000, cost: 38500, status: 'paid', days_due: 0, waste: 0, est_hours: 25, actual_hours: 41 },
      { item: 'MedCare AI Brand Kit', type: 'project', amount: 85000, cost: 26000, status: 'paid', days_due: 0, waste: 0, est_hours: 30, actual_hours: 29 },
      { item: 'Veloce EV Pitch Deck', type: 'project', amount: 55000, cost: 18000, status: 'pending', days_due: 16, waste: 0, est_hours: 18, actual_hours: 27 },
      { item: 'Cloud SaaS Email Flows', type: 'project', amount: 38000, cost: 12000, status: 'paid', days_due: 0, waste: 0, est_hours: 14, actual_hours: 15 },
      { item: 'Unused SaaS Subscriptions', type: 'expense', amount: 0, cost: 14200, status: 'paid', days_due: 0, waste: 14200, est_hours: 0, actual_hours: 0 },
    ],
  },
};

function makeId(prefix = 'r') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeRecord(raw) {
  const num = (v) => {
    const n = Number(String(v ?? '').replace(/[₹$,%\s,]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  return {
    id: raw.id ? String(raw.id) : makeId('rec'),
    item: String(raw.item || raw.name || raw.project || raw.title || 'Untitled Entry').trim().slice(0, 140),
    type: String(raw.type || 'sale').trim().toLowerCase().slice(0, 32),
    amount: num(raw.amount ?? raw.revenue ?? raw.total ?? raw.value),
    cost: num(raw.cost ?? raw.cogs ?? raw.expense),
    waste: num(raw.waste ?? raw.loss ?? raw.shrink ?? raw.refund),
    status: String(raw.status || 'paid').trim().toLowerCase().slice(0, 24),
    days_due: Math.max(0, Math.round(num(raw.days_due ?? raw.overdue ?? raw.days))),
    est_hours: num(raw.est_hours),
    actual_hours: num(raw.actual_hours),
    note: String(raw.note || '').trim().slice(0, 240),
    source: String(raw.source || 'app').trim().slice(0, 24),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function tenantKey(tenantId) {
  const safe = String(tenantId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return safe || 'default';
}

function targetFile(tenantId = 'default') {
  const k = tenantKey(tenantId);
  const name = k === 'default' ? '.kili_db.json' : `.kili_db_${k}.json`;
  return process.env.VERCEL ? path.join('/tmp', name) : path.join(LOCAL_DIR, name);
}

function readLocalDb(tenantId = 'default') {
  const fp = targetFile(tenantId);
  try {
    if (!fs.existsSync(fp)) return emptyDb();
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
    return { ...emptyDb(), ...parsed };
  } catch {
    return emptyDb();
  }
}

function writeLocalDb(db, tenantId = 'default') {
  const fp = targetFile(tenantId);
  const dir = path.dirname(fp);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db.updatedAt = new Date().toISOString();
  const tmp = `${fp}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmp, fp);
}

async function readCloudDb(tenantId = 'default') {
  const k = tenantKey(tenantId);
  if (hasUpstash()) {
    const res = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/get/kili_db_v1_${k}`, {
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
    });
    if (!res.ok) return readLocalDb(k);
    const data = await res.json();
    if (!data?.result) return emptyDb();
    return { ...emptyDb(), ...JSON.parse(data.result) };
  }
  if (hasSupabase()) {
    const url = `${process.env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/kili_state?id=eq.${encodeURIComponent(k)}&select=data`;
    const res = await fetch(url, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (!res.ok) return readLocalDb(k);
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows[0]?.data) return emptyDb();
    return { ...emptyDb(), ...rows[0].data };
  }
  return readLocalDb(k);
}

async function writeCloudDb(db, tenantId = 'default') {
  const k = tenantKey(tenantId);
  db.updatedAt = new Date().toISOString();
  if (hasUpstash()) {
    await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/set/kili_db_v1_${k}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(db)),
    });
    return;
  }
  if (hasSupabase()) {
    const url = `${process.env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/kili_state`;
    await fetch(url, {
      method: 'POST',
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({ id: k, data: db, updated_at: db.updatedAt }),
    });
    return;
  }
  writeLocalDb(db, k);
}

const memCache = new Map();

async function loadDb(tenantId = 'default') {
  const k = tenantKey(tenantId);
  if (hasSupabase() || hasUpstash()) {
    const db = await readCloudDb(k);
    memCache.set(k, db);
    return db;
  }
  if (!process.env.VERCEL || !memCache.has(k)) {
    memCache.set(k, readLocalDb(k));
  }
  return memCache.get(k);
}

async function saveDb(db, tenantId = 'default') {
  const k = tenantKey(tenantId);
  memCache.set(k, db);
  await writeCloudDb(db, k);
  return db;
}

export function computeSummary(records) {
  let revenue = 0;
  let cost = 0;
  let waste = 0;
  let overdue = 0;
  let overdueCount = 0;
  for (const r of records || []) {
    if (r.amount > 0) revenue += r.amount;
    if (r.cost > 0) cost += r.cost;
    if (r.waste > 0) waste += r.waste;
    if ((/overdue|unpaid|pending|late/.test(String(r.status || '').toLowerCase()) || r.days_due >= 15) && r.amount > 0) {
      overdue += r.amount;
      overdueCount += 1;
    }
  }
  return {
    count: (records || []).length,
    revenue: Math.round(revenue),
    cost: Math.round(cost),
    net: Math.round(revenue - cost),
    waste: Math.round(waste),
    overdue: Math.round(overdue),
    overdueCount,
  };
}

export async function getDbState(tenantId = 'default') {
  const db = await loadDb(tenantId);
  const recoveredTotal = Object.values(db.flawStates || {}).reduce(
    (s, st) => s + (st?.status === 'resolved' ? Number(st.recoveredAmount || 0) : 0),
    0,
  );
  return {
    storage: getStorageMode(),
    tenantId: tenantKey(tenantId),
    updatedAt: db.updatedAt,
    profile: db.profile,
    records: db.records,
    summary: computeSummary(db.records),
    scans: db.scans.slice(0, 12),
    flawStates: db.flawStates,
    recoveredTotal,
    whatsappMessages: db.whatsappMessages.slice(-40),
    tokenStats: db.tokenStats,
  };
}

export async function updateProfile(patch, tenantId = 'default') {
  const db = await loadDb(tenantId);
  db.profile = { ...db.profile, ...(patch || {}) };
  await saveDb(db, tenantId);
  return db.profile;
}

export async function addRecord(raw, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const rec = normalizeRecord(raw);
  db.records.unshift(rec);
  db.cache = {};
  await saveDb(db, tenantId);
  return { record: rec, summary: computeSummary(db.records) };
}

export async function bulkAddRecords(rows, replace = false, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const normalized = (Array.isArray(rows) ? rows : []).slice(0, 200).map(normalizeRecord);
  db.records = replace ? normalized : [...normalized, ...db.records].slice(0, 300);
  db.cache = {};
  await saveDb(db, tenantId);
  return { count: db.records.length, records: db.records, summary: computeSummary(db.records) };
}

export async function updateRecord(id, patch, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const idx = db.records.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const merged = normalizeRecord({ ...db.records[idx], ...patch, id });
  db.records[idx] = merged;
  db.cache = {};
  await saveDb(db, tenantId);
  return { record: merged, summary: computeSummary(db.records) };
}

export async function deleteRecord(id, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const before = db.records.length;
  db.records = db.records.filter((r) => r.id !== id);
  if (db.records.length !== before) {
    db.cache = {};
    await saveDb(db, tenantId);
  }
  return { ok: db.records.length !== before, summary: computeSummary(db.records) };
}

export async function setFlawStatus(flawKey, status, recoveredAmount = 0, tenantId = 'default') {
  const db = await loadDb(tenantId);
  db.flawStates[flawKey] = {
    status: status === 'resolved' ? 'resolved' : status === 'snoozed' ? 'snoozed' : 'open',
    recoveredAmount: Number(recoveredAmount) || 0,
    updatedAt: new Date().toISOString(),
  };
  await saveDb(db, tenantId);
  return db.flawStates[flawKey];
}

export async function addScan(scanSummary, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const entry = {
    id: makeId('scn'),
    ts: new Date().toISOString(),
    ...scanSummary,
  };
  db.scans = [entry, ...(db.scans || [])].slice(0, 25);
  db.tokenStats.totalScans = (db.tokenStats.totalScans || 0) + 1;
  await saveDb(db, tenantId);
  return entry;
}

export async function getCachedScan(fingerprint, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const hit = db.cache?.[fingerprint];
  if (!hit) return null;
  if (Date.now() - Number(hit.ts || 0) > 15 * 60 * 1000) return null;
  db.tokenStats.cacheHits = (db.tokenStats.cacheHits || 0) + 1;
  db.tokenStats.estimatedTokensSaved = (db.tokenStats.estimatedTokensSaved || 0) + (hit.tokensSaved || 1600);
  db.tokenStats.estimatedInrSaved = Number((((db.tokenStats.estimatedTokensSaved || 0) / 1000) * 0.08).toFixed(2));
  db.tokenStats.lastSavedAt = new Date().toISOString();
  await saveDb(db, tenantId);
  return hit.payload;
}

export async function setCachedScan(fingerprint, payload, tokensSaved = 1600, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const keys = Object.keys(db.cache || {});
  if (keys.length > 15) {
    delete db.cache[keys[0]];
  }
  db.cache[fingerprint] = { ts: Date.now(), tokensSaved, payload };
  await saveDb(db, tenantId);
}

export async function addWhatsAppMessage(msg, tenantId = 'default') {
  const db = await loadDb(tenantId);
  const entry = {
    id: makeId('wa'),
    ts: new Date().toISOString(),
    direction: msg.direction === 'out' ? 'out' : 'in',
    kind: msg.kind || 'text',
    from: msg.from || 'owner',
    text: String(msg.text || '').slice(0, 2000),
    action: msg.action || null,
    recordId: msg.recordId || null,
    mediaLabel: msg.mediaLabel || null,
  };
  db.whatsappMessages = [...(db.whatsappMessages || []), entry].slice(-80);
  await saveDb(db, tenantId);
  return entry;
}

export async function seedPreset(presetId = 'shop', tenantId = 'default') {
  const preset = SAMPLE_PRESETS[presetId] || SAMPLE_PRESETS.shop;
  const db = await loadDb(tenantId);
  db.profile = { ...db.profile, ...preset.profile };
  db.records = preset.records.map((r) => normalizeRecord({ ...r, source: `sample:${presetId}` }));
  db.flawStates = {};
  db.cache = {};
  await saveDb(db, tenantId);
  return getDbState(tenantId);
}

export async function resetDb(tenantId = 'default') {
  const db = emptyDb();
  await saveDb(db, tenantId);
  return getDbState(tenantId);
}

export async function handleDbRequest(req, res, url, readJson, sendJson) {
  const tenantId = getTenantId(req);
  try {
    if (url.pathname === '/api/db/state' && req.method === 'GET') {
      sendJson(res, 200, await getDbState(tenantId));
      return true;
    }
    if (url.pathname === '/api/db/profile' && req.method === 'PUT') {
      const body = await readJson(req);
      const profile = await updateProfile(body, tenantId);
      sendJson(res, 200, { ok: true, profile });
      return true;
    }
    if (url.pathname === '/api/db/records' && req.method === 'POST') {
      const body = await readJson(req);
      const out = await addRecord(body, tenantId);
      sendJson(res, 200, { ok: true, ...out });
      return true;
    }
    if (url.pathname === '/api/db/records/bulk' && req.method === 'POST') {
      const body = await readJson(req);
      const out = await bulkAddRecords(body.records, Boolean(body.replace), tenantId);
      sendJson(res, 200, { ok: true, ...out });
      return true;
    }
    if (url.pathname.startsWith('/api/db/records/') && req.method === 'PATCH') {
      const id = decodeURIComponent(url.pathname.slice('/api/db/records/'.length));
      const body = await readJson(req);
      const out = await updateRecord(id, body, tenantId);
      sendJson(res, out ? 200 : 404, out ? { ok: true, ...out } : { error: 'Record not found' });
      return true;
    }
    if (url.pathname.startsWith('/api/db/records/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/db/records/'.length));
      const out = await deleteRecord(id, tenantId);
      sendJson(res, 200, out);
      return true;
    }
    if (url.pathname === '/api/db/flaw' && req.method === 'POST') {
      const body = await readJson(req);
      const state = await setFlawStatus(String(body.key || ''), body.status, body.recoveredAmount, tenantId);
      sendJson(res, 200, { ok: true, state });
      return true;
    }
    if (url.pathname === '/api/db/seed' && req.method === 'POST') {
      const body = await readJson(req);
      const state = await seedPreset(body.presetId || 'shop', tenantId);
      sendJson(res, 200, { ok: true, ...state });
      return true;
    }
    if (url.pathname === '/api/db/reset' && req.method === 'POST') {
      const state = await resetDb(tenantId);
      sendJson(res, 200, { ok: true, ...state });
      return true;
    }
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Database error' });
    return true;
  }
  return false;
}
