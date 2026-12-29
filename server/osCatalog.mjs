/**
 * kili · Universal Windows App Discovery Catalog (server/osCatalog.mjs)
 *
 * Scans Windows Start Menu shortcuts (.lnk) once at startup (~30ms, zero extra packages)
 * so kili can discover and launch ANY installed app on the user's PC (Excel, Spotify,
 * Tally, Discord, Blender, Obsidian, Postman, Notepad++, anything) without hardcoded lists!
 *
 * Respects secretGuard.mjs: raw shells (cmd, powershell, pwsh, wt, bash, wsl) are ALWAYS excluded.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isShellApp } from './secretGuard.mjs';

let _cache = null;
let _cacheTs = 0;

function walkShortcuts(dir, out, depth = 0) {
  if (!dir || depth > 4 || !fs.existsSync(dir)) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (out.length > 400) return;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkShortcuts(full, out, depth + 1);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.lnk')) {
      const displayName = ent.name.slice(0, -4).trim();
      const norm = displayName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!norm) continue;
      if (/\b(uninstall|readme|help|release notes|documentation|manual|update|updater|license|website|visit)\b/.test(norm)) {
        continue;
      }
      if (isShellApp(displayName) || /\b(command prompt|windows powershell|powershell|windows terminal|git bash|wsl|developer command prompt)\b/.test(norm)) {
        continue;
      }
      out.push({ name: displayName, norm, path: full });
    }
  }
}

export function getInstalledApps(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && _cache && now - _cacheTs < 5 * 60 * 1000) {
    return _cache;
  }
  if (process.platform !== 'win32') {
    _cache = [];
    _cacheTs = now;
    return _cache;
  }
  const roots = [
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu\\Programs'),
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData\\Roaming'), 'Microsoft\\Windows\\Start Menu\\Programs'),
  ];
  const raw = [];
  for (const r of roots) walkShortcuts(r, raw);

  // Deduplicate by normalized name
  const seen = new Set();
  const dedup = [];
  for (const item of raw) {
    if (seen.has(item.norm)) continue;
    seen.add(item.norm);
    dedup.push(item);
  }
  dedup.sort((a, b) => a.name.localeCompare(b.name));
  _cache = dedup;
  _cacheTs = now;
  return _cache;
}

export function findInstalledApp(query) {
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!q || isShellApp(q)) return null;
  const qCompact = q.replace(/\s+/g, '');
  const apps = getInstalledApps();

  // 1) Exact match
  const exact = apps.find((a) => a.norm === q || a.norm.replace(/\s+/g, '') === qCompact);
  if (exact) return exact;

  // 2) Word-boundary / prefix / substring scoring
  const tokens = q.split(' ').filter((t) => t.length >= 2);
  let best = null;
  let bestScore = 0;
  for (const a of apps) {
    let score = 0;
    const compact = a.norm.replace(/\s+/g, '');
    if (compact.startsWith(qCompact)) score += 60;
    else if (compact.includes(qCompact) && qCompact.length >= 3) score += 40;
    for (const tok of tokens) {
      if (a.norm.split(' ').includes(tok)) score += 30;
      else if (a.norm.includes(tok)) score += 12;
    }
    // Prefer shorter clean names (e.g., "Excel" over "Excel Online Helper")
    if (score > 0) score -= Math.min(15, Math.floor(a.norm.length / 4));
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return bestScore >= 24 ? best : null;
}

/**
 * Returns a tiny list of installed apps relevant to the user's goal (saves tokens!).
 */
export function suggestAppsForGoal(goal, limit = 8) {
  const apps = getInstalledApps();
  if (!apps.length) return [];
  const words = String(goal || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^(the|and|for|open|launch|start|run|use|with|this|that|into|from|put|make|find|show|check|app|please)$/.test(w));
  if (!words.length) return [];
  const scored = [];
  for (const a of apps) {
    let score = 0;
    for (const w of words) {
      if (a.norm === w) score += 100;
      else if (a.norm.includes(w)) score += 30;
    }
    if (score > 0) scored.push({ name: a.name, score });
  }
  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  return scored.slice(0, limit).map((s) => s.name);
}
