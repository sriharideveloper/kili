/**
 * kili · Multi-Company Registry per User Account (server/companies.mjs)
 *
 * Allows a single signed-in owner to manage multiple completely isolated businesses
 * (separate Upstash Redis DB partition per company) while sharing the account's
 * daily AI quota & 10-day free launch window (`authUser.id`).
 */
import { Redis } from '@upstash/redis';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DIR = path.resolve(__dirname, '..', 'agent_workspace');

function getRedis() {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

function defaultRegistry() {
  return {
    companies: [
      {
        id: 'main',
        name: 'My Business',
        industry: 'SMB',
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function localFile(userId) {
  const safe = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(process.env.VERCEL ? '/tmp' : LOCAL_DIR, `.kili_companies_${safe}.json`);
}

async function loadRegistry(userId) {
  const r = getRedis();
  if (r) {
    try {
      const data = await r.get(`kili_companies:${userId}`);
      if (data && Array.isArray(data.companies) && data.companies.length > 0) return data;
      return defaultRegistry();
    } catch {
      // fall through
    }
  }
  const fp = localFile(userId);
  try {
    if (!fs.existsSync(fp)) return defaultRegistry();
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
    if (parsed && Array.isArray(parsed.companies) && parsed.companies.length > 0) return parsed;
  } catch {
    // ignore
  }
  return defaultRegistry();
}

async function saveRegistry(userId, reg) {
  const r = getRedis();
  if (r) {
    await r.set(`kili_companies:${userId}`, reg);
    return;
  }
  const fp = localFile(userId);
  const dir = path.dirname(fp);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(reg, null, 2), 'utf-8');
}

export function resolveCompanyId(req) {
  const hdr = req.headers['x-company-id'];
  const raw = typeof hdr === 'string' && hdr.trim() ? hdr.trim() : 'main';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || 'main';
}

export function buildCompanyTenantId(userId, companyId) {
  const safeUser = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const safeComp = String(companyId || 'main').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  return `${safeUser}__${safeComp}`;
}

export async function handleCompaniesRequest(req, res, url, userId, readJson, sendJson) {
  if (url.pathname === '/api/companies' && req.method === 'GET') {
    const reg = await loadRegistry(userId);
    sendJson(res, 200, { ok: true, companies: reg.companies });
    return true;
  }

  if (url.pathname === '/api/companies' && req.method === 'POST') {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 48);
    const industry = String(body.industry || 'SMB').trim().slice(0, 48);
    if (!name) {
      sendJson(res, 400, { error: 'Enter a company name.' });
      return true;
    }
    const reg = await loadRegistry(userId);
    if (reg.companies.length >= 10) {
      sendJson(res, 400, { error: 'Up to 10 companies per account.' });
      return true;
    }
    const company = {
      id: `c_${crypto.randomBytes(4).toString('hex')}`,
      name,
      industry,
      createdAt: new Date().toISOString(),
    };
    reg.companies.push(company);
    await saveRegistry(userId, reg);
    sendJson(res, 200, { ok: true, company, companies: reg.companies });
    return true;
  }

  if (url.pathname.startsWith('/api/companies/') && req.method === 'DELETE') {
    const id = decodeURIComponent(url.pathname.slice('/api/companies/'.length));
    const reg = await loadRegistry(userId);
    if (reg.companies.length <= 1) {
      sendJson(res, 400, { error: 'You need at least one company.' });
      return true;
    }
    reg.companies = reg.companies.filter((c) => c.id !== id);
    await saveRegistry(userId, reg);
    sendJson(res, 200, { ok: true, companies: reg.companies });
    return true;
  }

  return false;
}
