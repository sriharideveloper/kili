/**
 * Persistent lightweight Safety Net & Action Audit Log (in-memory ring + JSONL file).
 * Records every executed, approved, skipped, or blocked action across Companion & Open Skydive.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSecrets } from './secretGuard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIT_FILE = path.resolve(__dirname, '..', 'agent_workspace', '.kili_audit.jsonl');

const MAX_ITEMS = 80;
const auditRing = [];

function ensureDir() {
  const dir = path.dirname(AUDIT_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function recordAudit({ tool, action, detail, risk = 'safe', ok = true, durationMs = 0 }) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(),
    tool: String(tool || 'agent'),
    action: String(action || ''),
    detail: redactSecrets(detail).slice(0, 260),
    risk, // 'safe' | 'approved' | 'pending' | 'blocked' | 'skipped'
    ok: Boolean(ok),
    durationMs: Math.round(Number(durationMs) || 0),
  };
  auditRing.unshift(entry);
  if (auditRing.length > MAX_ITEMS) auditRing.length = MAX_ITEMS;
  try {
    ensureDir();
    fs.appendFileSync(AUDIT_FILE, JSON.stringify(entry) + '\n', 'utf-8');
  } catch {
    // non-fatal
  }
  return entry;
}

export function getAuditLog(limit = 30) {
  return auditRing.slice(0, Math.max(1, Math.min(MAX_ITEMS, limit)));
}

export function clearAuditLog() {
  auditRing.length = 0;
  try {
    if (fs.existsSync(AUDIT_FILE)) fs.unlinkSync(AUDIT_FILE);
  } catch {
    // ignore
  }
}
