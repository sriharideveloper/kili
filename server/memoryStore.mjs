/**
 * Real persistent long-term memory for kili (survives page reloads AND server restarts!).
 * Stored locally inside agent_workspace/.kili_memory.json (git-ignored, private).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MEMORY_FILE = path.resolve(__dirname, '..', 'agent_workspace', '.kili_memory.json');

const DEFAULT_MEM = {
  facts: [], // [{ id, text, ts }]
  recentTurns: [], // [{ role, text, ts }]
};

function readMem() {
  try {
    if (!fs.existsSync(MEMORY_FILE)) return { ...DEFAULT_MEM };
    const parsed = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
    return {
      facts: Array.isArray(parsed.facts) ? parsed.facts.slice(-40) : [],
      recentTurns: Array.isArray(parsed.recentTurns) ? parsed.recentTurns.slice(-30) : [],
    };
  } catch {
    return { ...DEFAULT_MEM };
  }
}

function writeMem(mem) {
  try {
    const dir = path.dirname(MEMORY_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(mem, null, 2), 'utf-8');
  } catch {
    // non-fatal
  }
}

export function getMemoryContext() {
  const mem = readMem();
  return {
    facts: mem.facts.map((f) => f.text),
    recentTurns: mem.recentTurns.slice(-12),
  };
}

export function rememberFact(text) {
  const clean = String(text || '').trim().slice(0, 220);
  if (!clean) return { ok: false, summary: 'Empty memory fact.' };
  const mem = readMem();
  const exists = mem.facts.some((f) => f.text.toLowerCase() === clean.toLowerCase());
  if (!exists) {
    mem.facts.push({ id: `${Date.now()}`, text: clean, ts: Date.now() });
    if (mem.facts.length > 40) mem.facts = mem.facts.slice(-40);
    writeMem(mem);
  }
  return { ok: true, fact: clean, summary: `Remembered: “${clean}”` };
}

export function forgetFact(textOrId) {
  const needle = String(textOrId || '').trim().toLowerCase();
  const mem = readMem();
  const before = mem.facts.length;
  mem.facts = mem.facts.filter((f) => f.id !== needle && !f.text.toLowerCase().includes(needle));
  writeMem(mem);
  return { ok: mem.facts.length < before, summary: `Removed ${before - mem.facts.length} memory item(s).` };
}

export function appendTurn(role, text) {
  const clean = String(text || '').trim().slice(0, 480);
  if (!clean) return;
  const mem = readMem();
  mem.recentTurns.push({ role: role === 'user' ? 'user' : 'assistant', text: clean, ts: Date.now() });
  if (mem.recentTurns.length > 30) mem.recentTurns = mem.recentTurns.slice(-30);
  writeMem(mem);
}

export function clearMemory() {
  writeMem({ ...DEFAULT_MEM });
  return { ok: true };
}
