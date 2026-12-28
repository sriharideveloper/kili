/**
 * Professional Job Deliverable Tools for Skydive (100% pure Node.js, zero extra installs).
 * Creates real, downloadable, inspectable & reiterable artifacts inside agent_workspace/:
 *  - write_doc         (.html / .md reports, PRDs, memos, SOPs, proposals, cover letters)
 *  - write_spreadsheet (.csv budgets, KPI trackers, backlogs, lead lists, content calendars)
 *  - write_slides      (.html interactive keyboard-navigable slide deck with speaker notes & print-to-PDF)
 *  - read_workspace    (reads back existing files so Sarvam 105B can iterate/refine without redoing!)
 */

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_WORKSPACE } from './agentActions.mjs';

function ensureWorkspace() {
  if (!fs.existsSync(AGENT_WORKSPACE)) {
    fs.mkdirSync(AGENT_WORKSPACE, { recursive: true });
  }
}

function sanitizeName(raw, fallbackExt = '.html') {
  const base = String(raw || 'deliverable')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 64);
  if (!base) return `deliverable${fallbackExt}`;
  return path.extname(base) ? base : `${base}${fallbackExt}`;
}

function safePath(filename) {
  ensureWorkspace();
  const full = path.resolve(AGENT_WORKSPACE, filename);
  if (!full.startsWith(AGENT_WORKSPACE + path.sep)) {
    throw new Error('Blocked unsafe workspace path');
  }
  return full;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvCell(v) {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function executeWriteDoc({ filename, title, content, format = 'html' }) {
  const isMd = format === 'md' || String(filename || '').toLowerCase().endsWith('.md');
  const safeName = sanitizeName(filename || title || 'document', isMd ? '.md' : '.html');
  const full = safePath(safeName);

  let out = String(content || '');
  if (!isMd && !/<html/i.test(out)) {
    // Convert plain/markdown-like content into a clean print-ready editorial HTML document
    const blocks = out
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean)
      .map((b) => {
        if (b.startsWith('### ')) return `<h3>${escapeHtml(b.slice(4))}</h3>`;
        if (b.startsWith('## ')) return `<h2>${escapeHtml(b.slice(3))}</h2>`;
        if (b.startsWith('# ')) return `<h1>${escapeHtml(b.slice(2))}</h1>`;
        if (/^[-*] /m.test(b)) {
          const items = b
            .split(/\n/)
            .map((l) => l.replace(/^[-*]\s*/, '').trim())
            .filter(Boolean)
            .map((l) => `<li>${escapeHtml(l)}</li>`)
            .join('');
          return `<ul>${items}</ul>`;
        }
        return `<p>${escapeHtml(b).replace(/\n/g, '<br/>')}</p>`;
      })
      .join('\n');

    out = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title || safeName)}</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#0b0c0f;color:#e5e7eb;line-height:1.65;padding:48px 20px}
  .doc{max-width:780px;margin:0 auto;background:#12151c;border:1px solid rgba(255,255,255,.09);border-radius:18px;padding:44px 48px;box-shadow:0 24px 64px rgba(0,0,0,.45)}
  h1{margin:0 0 8px;font-size:28px;letter-spacing:-.02em;color:#f8fafc}
  h2{margin:28px 0 8px;font-size:19px;color:#38bdf8;border-bottom:1px solid rgba(255,255,255,.08);padding-bottom:6px}
  h3{margin:20px 0 6px;font-size:15px;color:#cbd5e1}
  p,li{font-size:14.5px;color:#cbd5e1}
  ul{padding-left:20px}
  .meta{font-size:12px;color:#64748b;margin-bottom:24px;text-transform:uppercase;letter-spacing:.08em}
  @media print{body{background:#fff;color:#111;padding:0}.doc{background:#fff;border:none;box-shadow:none;padding:24px}h1,h2,h3,p,li{color:#111}}
</style></head><body><article class="doc">
<div class="meta">Skydive · Pure Sarvam Workspace · ${new Date().toLocaleDateString()}</div>
<h1>${escapeHtml(title || safeName)}</h1>
${blocks}
</article></body></html>`;
  }

  fs.writeFileSync(full, out, 'utf-8');
  return {
    ok: true,
    action: 'write_doc',
    filename: safeName,
    path: full,
    previewUrl: `/workspace/${encodeURIComponent(safeName)}`,
    summary: `Saved doc ${safeName}`,
  };
}

export function executeWriteSpreadsheet({ filename, headers = [], rows = [], csv }) {
  const safeName = sanitizeName(filename || 'tracker', '.csv');
  const full = safePath(safeName);

  let out = '';
  if (typeof csv === 'string' && csv.trim()) {
    out = csv.trim() + '\n';
  } else {
    const lines = [];
    if (Array.isArray(headers) && headers.length > 0) {
      lines.push(headers.map(csvCell).join(','));
    }
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (Array.isArray(row)) lines.push(row.map(csvCell).join(','));
      }
    }
    out = lines.join('\n') + '\n';
  }

  fs.writeFileSync(full, out, 'utf-8');
  return {
    ok: true,
    action: 'write_spreadsheet',
    filename: safeName,
    path: full,
    previewUrl: `/workspace/${encodeURIComponent(safeName)}`,
    rowCount: Math.max(0, out.trim().split(/\r?\n/).length - 1),
    summary: `Saved sheet ${safeName} (${Math.max(0, out.trim().split(/\r?\n/).length - 1)} rows)`,
  };
}

export function executeWriteSlides({ filename, title, slides = [] }) {
  const safeName = sanitizeName(filename || title || 'deck', '.html');
  const full = safePath(safeName);
  const cleanSlides =
    Array.isArray(slides) && slides.length > 0
      ? slides.slice(0, 20)
      : [{ heading: title || 'Presentation', bullets: ['Generated by Skydive · Pure Sarvam'], notes: '' }];

  const slidesJson = JSON.stringify(cleanSlides).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title || safeName)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;height:100vh;background:#08090c;color:#f8fafc;font-family:Inter,system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden}
  .deck{width:min(1040px,92vw);aspect-ratio:16/9;background:radial-gradient(ellipse at 20% 0%,rgba(56,189,248,.16),transparent 52%),#10131a;border:1px solid rgba(255,255,255,.12);border-radius:22px;padding:56px 68px;display:flex;flex-direction:column;justify-content:center;box-shadow:0 30px 90px rgba(0,0,0,.6);position:relative}
  .kicker{font-size:12px;text-transform:uppercase;letter-spacing:.14em;color:#38bdf8;font-weight:700;margin-bottom:14px}
  h1{margin:0 0 22px;font-size:clamp(28px,4vw,46px);letter-spacing:-.03em;line-height:1.12}
  ul{margin:0;padding-left:26px;display:flex;flex-direction:column;gap:14px}
  li{font-size:clamp(16px,2vw,22px);color:#cbd5e1;line-height:1.45}
  .hud{position:fixed;bottom:22px;display:flex;gap:10px;align-items:center;background:rgba(16,19,26,.9);border:1px solid rgba(255,255,255,.14);padding:7px 14px;border-radius:999px;font-size:12.5px}
  button{background:rgba(255,255,255,.08);color:#f8fafc;border:1px solid rgba(255,255,255,.14);padding:6px 12px;border-radius:999px;cursor:pointer;font-weight:600}
  button:hover{background:rgba(56,189,248,.2)}
  .notes{position:absolute;bottom:20px;left:68px;right:68px;font-size:12.5px;color:#94a3b8;font-style:italic;display:none}
  .notes.show{display:block}
</style></head><body>
<div class="deck">
  <div class="kicker" id="kicker"></div>
  <h1 id="heading"></h1>
  <ul id="bullets"></ul>
  <div class="notes" id="notes"></div>
</div>
<div class="hud">
  <button onclick="go(-1)">← Prev</button>
  <span id="counter"></span>
  <button onclick="go(1)">Next →</button>
  <button onclick="document.getElementById('notes').classList.toggle('show')">Notes</button>
</div>
<script>
  const slides=${slidesJson};let i=0;
  function render(){const s=slides[i];document.getElementById('kicker').textContent=${JSON.stringify(String(title || 'Deck'))}+' · '+(i+1)+'/'+slides.length;document.getElementById('heading').textContent=s.heading||s.title||'';document.getElementById('bullets').innerHTML=(s.bullets||[]).map(b=>'<li>'+String(b).replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</li>').join('');document.getElementById('notes').textContent=s.notes||'';document.getElementById('counter').textContent=(i+1)+' / '+slides.length}
  function go(d){i=Math.max(0,Math.min(slides.length-1,i+d));render()}
  window.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key===' ')go(1);if(e.key==='ArrowLeft')go(-1)});
  render();
</script></body></html>`;

  fs.writeFileSync(full, html, 'utf-8');
  return {
    ok: true,
    action: 'write_slides',
    filename: safeName,
    path: full,
    previewUrl: `/workspace/${encodeURIComponent(safeName)}`,
    slideCount: cleanSlides.length,
    summary: `Built ${cleanSlides.length}-slide deck ${safeName}`,
  };
}

export function readWorkspaceSnippet(filename, maxChars = 3500) {
  ensureWorkspace();
  const clean = path.basename(String(filename || ''));
  const full = safePath(clean);
  if (!fs.existsSync(full)) return null;
  const content = fs.readFileSync(full, 'utf-8');
  return {
    filename: clean,
    content: content.slice(0, maxChars),
    truncated: content.length > maxChars,
    size: content.length,
  };
}

export function readWorkspaceFull(filename) {
  ensureWorkspace();
  const clean = path.basename(String(filename || ''));
  const full = safePath(clean);
  if (!fs.existsSync(full)) return null;
  return {
    filename: clean,
    content: fs.readFileSync(full, 'utf-8'),
    previewUrl: `/workspace/${encodeURIComponent(clean)}`,
  };
}

export function listRecentWorkspaceFiles(limit = 10) {
  ensureWorkspace();
  return fs
    .readdirSync(AGENT_WORKSPACE)
    .filter((f) => !f.startsWith('.'))
    .map((name) => {
      const full = path.join(AGENT_WORKSPACE, name);
      const stat = fs.statSync(full);
      return {
        name,
        size: stat.size,
        mtime: stat.mtimeMs,
        previewUrl: `/workspace/${encodeURIComponent(name)}`,
      };
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit);
}

/**
 * Built-in Job Autopilot Role Packs (entire professional workflow suites).
 */
export const JOB_ROLE_PACKS = [
  {
    id: 'founder',
    role: 'Founder / CEO',
    tagline: 'Pitch deck, investor update, KPI sheet & outreach',
    defaultGoal: 'Act as my startup CEO chief of staff: produce an executive investor update doc, a 6-slide pitch deck, a 12-month KPI tracker CSV, and a concise Gmail investor follow-up draft.',
  },
  {
    id: 'engineer',
    role: 'Software Engineer',
    tagline: 'Tech spec, working prototype, API plan & PR memo',
    defaultGoal: 'Act as a senior software engineer: write a concise technical design spec doc, build a working interactive HTML prototype, create a test-plan CSV matrix, and write a clean PR summary doc.',
  },
  {
    id: 'pm',
    role: 'Product Manager',
    tagline: 'PRD, sprint backlog CSV, stakeholder deck & launch mail',
    defaultGoal: 'Act as a staff product manager: create a sharp PRD doc, a prioritized sprint backlog CSV, a 6-slide stakeholder alignment deck, and a launch announcement email draft.',
  },
  {
    id: 'marketing',
    role: 'Marketing / Growth',
    tagline: 'Campaign strategy, 30-day calendar CSV & landing page',
    defaultGoal: 'Act as a head of growth: produce a campaign strategy doc, a 14-day content calendar CSV, a polished HTML landing page preview, and a launch email draft.',
  },
  {
    id: 'sales',
    role: 'Sales / BizDev',
    tagline: 'Lead pipeline CSV, pitch deck & outreach sequence',
    defaultGoal: 'Act as an enterprise AE: build a structured prospect pipeline CSV, a 5-slide discovery pitch deck, a cold outreach playbook doc, and a personalized Gmail follow-up draft.',
  },
  {
    id: 'finance',
    role: 'Finance / Ops',
    tagline: 'Budget forecast CSV, variance memo & board slides',
    defaultGoal: 'Act as a VP of Finance: build a monthly department budget forecast CSV, a variance analysis memo doc, and a 5-slide board review deck.',
  },
  {
    id: 'analyst',
    role: 'Research Analyst',
    tagline: 'Research brief, comparison matrix CSV & exec deck',
    defaultGoal: 'Act as a strategy analyst: create a structured research brief doc, a vendor/option comparison matrix CSV, and a 5-slide executive summary deck.',
  },
];
