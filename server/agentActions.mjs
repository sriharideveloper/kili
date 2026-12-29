import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findInstalledApp } from './osCatalog.mjs';
import { isShellApp } from './secretGuard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const AGENT_WORKSPACE = path.resolve(__dirname, '..', 'agent_workspace');
const PAINT_SCRIPT = path.join(__dirname, 'paint_drawer.py');

function ensureWorkspace() {
  if (!fs.existsSync(AGENT_WORKSPACE)) {
    fs.mkdirSync(AGENT_WORKSPACE, { recursive: true });
  }
}

function safeWorkspacePath(rawName) {
  ensureWorkspace();
  const cleaned =
    String(rawName || 'output.txt')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 64) || 'output.txt';
  const full = path.resolve(AGENT_WORKSPACE, cleaned);
  if (!full.startsWith(AGENT_WORKSPACE + path.sep)) {
    throw new Error('Invalid file path');
  }
  return { full, filename: path.basename(full) };
}

function isAllowedUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function firstExisting(paths) {
  for (const p of paths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || '';

const BROWSER_PATHS = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(LOCAL_APP_DATA, 'Google\\Chrome\\Application\\chrome.exe'),
  ],
  brave: [
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    path.join(LOCAL_APP_DATA, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
  ],
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  firefox: [
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
  ],
};

const IDE_PATHS = {
  vscode: [
    path.join(LOCAL_APP_DATA, 'Programs\\Microsoft VS Code\\Code.exe'),
    'C:\\Program Files\\Microsoft VS Code\\Code.exe',
  ],
  cursor: [path.join(LOCAL_APP_DATA, 'Programs\\cursor\\Cursor.exe')],
  antigravity: [path.join(LOCAL_APP_DATA, 'Programs\\Antigravity\\Antigravity.exe')],
};

const OFFICE_PATHS = {
  excel: [
    'C:\\Program Files\\Microsoft Office\\root\\Office16\\EXCEL.EXE',
    'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\EXCEL.EXE',
    'C:\\Program Files\\Microsoft Office\\Office16\\EXCEL.EXE',
    'C:\\Program Files\\Microsoft Office\\Office15\\EXCEL.EXE',
  ],
  word: [
    'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE',
    'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\WINWORD.EXE',
    'C:\\Program Files\\Microsoft Office\\Office16\\WINWORD.EXE',
  ],
  powerpoint: [
    'C:\\Program Files\\Microsoft Office\\root\\Office16\\POWERPNT.EXE',
    'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\POWERPNT.EXE',
    'C:\\Program Files\\Microsoft Office\\Office16\\POWERPNT.EXE',
  ],
};

export function detectInstalledTools() {
  const browsers = Object.keys(BROWSER_PATHS).filter((b) => Boolean(firstExisting(BROWSER_PATHS[b])));
  const ides = Object.keys(IDE_PATHS).filter((i) => Boolean(firstExisting(IDE_PATHS[i])));
  return { browsers, ides, hasPaint: process.platform === 'win32' };
}

function spawnDetached(exe, args = []) {
  return new Promise((resolve) => {
    try {
      const child = spawn(exe, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.on('error', () => resolve(false));
      child.unref();
      resolve(true);
    } catch {
      resolve(false);
    }
  });
}

function openExternal(target, browser = 'default') {
  const bKey = String(browser || 'default').toLowerCase().trim();
  if (process.platform === 'win32' && bKey !== 'default' && BROWSER_PATHS[bKey]) {
    const exe = firstExisting(BROWSER_PATHS[bKey]);
    if (exe) {
      return spawnDetached(exe, ['--new-tab', target]).then((ok) => ({
        ok,
        usedBrowser: bKey,
        exe,
      }));
    }
  }
  return new Promise((resolve) => {
    try {
      if (process.platform === 'win32') {
        const child = spawn('cmd', ['/c', 'start', '""', target], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.unref();
      } else if (process.platform === 'darwin') {
        const child = spawn('open', [target], { detached: true, stdio: 'ignore' });
        child.unref();
      } else {
        const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
        child.unref();
      }
      resolve({ ok: true, usedBrowser: 'default' });
    } catch {
      resolve({ ok: false, usedBrowser: 'default' });
    }
  });
}

const APP_MAP = {
  mail: { kind: 'url', target: 'https://mail.google.com', label: 'Gmail' },
  gmail: { kind: 'url', target: 'https://mail.google.com', label: 'Gmail' },
  calendar: { kind: 'url', target: 'https://calendar.google.com', label: 'Google Calendar' },
  docs: { kind: 'url', target: 'https://docs.google.com', label: 'Google Docs' },
  sheets: { kind: 'url', target: 'https://sheets.google.com', label: 'Google Sheets' },
  slides: { kind: 'url', target: 'https://slides.google.com', label: 'Google Slides' },
  drive: { kind: 'url', target: 'https://drive.google.com', label: 'Google Drive' },
  github: { kind: 'url', target: 'https://github.com', label: 'GitHub' },
  youtube: { kind: 'url', target: 'https://www.youtube.com', label: 'YouTube' },
  notion: { kind: 'url', target: 'https://www.notion.so', label: 'Notion' },
  figma: { kind: 'url', target: 'https://www.figma.com', label: 'Figma' },
  whatsapp: { kind: 'url', target: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  swiggy: { kind: 'url', target: 'https://www.swiggy.com', label: 'Swiggy' },
  zomato: { kind: 'url', target: 'https://www.zomato.com', label: 'Zomato' },
  blinkit: { kind: 'url', target: 'https://blinkit.com', label: 'Blinkit' },
  irctc: { kind: 'url', target: 'https://www.irctc.co.in/nget/train-search', label: 'IRCTC Trains' },
  makemytrip: { kind: 'url', target: 'https://www.makemytrip.com', label: 'MakeMyTrip' },
  amazon: { kind: 'url', target: 'https://www.amazon.in', label: 'Amazon India' },
  flipkart: { kind: 'url', target: 'https://www.flipkart.com', label: 'Flipkart' },
  skydive: { kind: 'url', target: 'https://www.thrillophilia.com/skydiving-in-india', label: 'Skydiving in India' },
  chatgpt: { kind: 'url', target: 'https://chatgpt.com', label: 'ChatGPT' },
  sarvam: { kind: 'url', target: 'https://dashboard.sarvam.ai', label: 'Sarvam Dashboard' },
  chrome: { kind: 'browser', browser: 'chrome', label: 'Google Chrome' },
  brave: { kind: 'browser', browser: 'brave', label: 'Brave' },
  edge: { kind: 'browser', browser: 'edge', label: 'Microsoft Edge' },
  firefox: { kind: 'browser', browser: 'firefox', label: 'Firefox' },
  vscode: { kind: 'ide', ide: 'vscode', label: 'VS Code' },
  cursor: { kind: 'ide', ide: 'cursor', label: 'Cursor' },
  antigravity: { kind: 'ide', ide: 'antigravity', label: 'Antigravity IDE' },
  paint: { kind: 'cmd', cmd: 'mspaint.exe', args: [], label: 'MS Paint' },
  mspaint: { kind: 'cmd', cmd: 'mspaint.exe', args: [], label: 'MS Paint' },
  terminal: { kind: 'cmd', cmd: 'wt.exe', args: ['-d', AGENT_WORKSPACE], label: 'Windows Terminal' },
  notepad: { kind: 'cmd', cmd: 'notepad.exe', args: [], label: 'Notepad' },
  calculator: { kind: 'cmd', cmd: 'calc.exe', args: [], label: 'Calculator' },
  explorer: { kind: 'cmd', cmd: 'explorer.exe', args: [AGENT_WORKSPACE], label: 'File Explorer' },
  excel: { kind: 'office', app: 'excel', fallbackUrl: 'https://sheets.google.com', label: 'Microsoft Excel' },
  word: { kind: 'office', app: 'word', fallbackUrl: 'https://docs.google.com', label: 'Microsoft Word' },
  powerpoint: { kind: 'office', app: 'powerpoint', fallbackUrl: 'https://slides.google.com', label: 'Microsoft PowerPoint' },
};

export async function executeOpenUrl(url, browser = 'default') {
  let resolvedUrl = String(url || '').trim();

  // Safely map blank/newtab requests to a clean browser page instead of blocking them
  if (/^(about:blank|chrome:\/\/newtab|edge:\/\/newtab|brave:\/\/newtab)$/i.test(resolvedUrl)) {
    resolvedUrl = 'https://www.google.com';
  }

  // Safely map local agent_workspace file paths or file:// URLs straight to our HTTP preview server!
  if (/^file:\/\//i.test(resolvedUrl) || /^[a-zA-Z]:[\\/]/.test(resolvedUrl) || /^\/workspace\//i.test(resolvedUrl)) {
    const cleanedPath = decodeURIComponent(
      resolvedUrl.replace(/^file:\/\/\/?/i, '').replace(/\//g, path.sep),
    );
    const basename = path.basename(cleanedPath);
    const wsCandidate = path.resolve(AGENT_WORKSPACE, basename);
    if (wsCandidate.startsWith(AGENT_WORKSPACE + path.sep) && fs.existsSync(wsCandidate)) {
      resolvedUrl = `http://localhost:${process.env.KILI_ACTUAL_PORT || process.env.PORT || 4173}/workspace/${encodeURIComponent(basename)}`;
    } else if (fs.existsSync(cleanedPath) && fs.statSync(cleanedPath).isFile()) {
      const ext = path.extname(cleanedPath).toLowerCase();
      if (['.html', '.htm', '.svg', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.txt'].includes(ext)) {
        const out = await openExternal(cleanedPath, browser);
        return {
          ok: out.ok,
          action: 'open_url',
          target: cleanedPath,
          browser: out.usedBrowser,
          summary: out.ok ? `Opened ${basename}${out.usedBrowser !== 'default' ? ` in ${out.usedBrowser}` : ''}` : `Could not open ${basename}`,
        };
      }
    }
  }

  if (!isAllowedUrl(resolvedUrl)) {
    return { ok: false, summary: `Blocked unsafe or missing URL: ${resolvedUrl.slice(0, 80)}` };
  }
  const out = await openExternal(resolvedUrl, browser);
  const bLabel = out.usedBrowser !== 'default' ? ` in ${out.usedBrowser}` : '';
  return {
    ok: out.ok,
    action: 'open_url',
    target: resolvedUrl,
    browser: out.usedBrowser,
    summary: out.ok ? `Opened ${resolvedUrl}${bLabel}` : `Could not open ${resolvedUrl}`,
  };
}

export async function executeOpenInIde({ filename = '', ide = 'vscode' } = {}) {
  const ideKey = String(ide || 'vscode').toLowerCase().trim();
  const exe = firstExisting(IDE_PATHS[ideKey] || IDE_PATHS.vscode);
  const target = filename ? safeWorkspacePath(filename).full : AGENT_WORKSPACE;

  if (ideKey === 'notepad') {
    const ok = await spawnDetached('notepad.exe', [target]);
    return { ok, action: 'open_in_ide', target, summary: ok ? `Opened ${path.basename(target)} in Notepad` : 'Failed to open Notepad' };
  }

  if (!exe) {
    return { ok: false, summary: `IDE "${ideKey}" is not installed at standard path.` };
  }
  const ok = await spawnDetached(exe, [target]);
  const label = ideKey === 'vscode' ? 'VS Code' : ideKey === 'antigravity' ? 'Antigravity IDE' : ideKey;
  return {
    ok,
    action: 'open_in_ide',
    ide: ideKey,
    target,
    summary: ok ? `Opened ${filename ? path.basename(target) : 'agent_workspace'} in ${label}` : `Failed to launch ${label}`,
  };
}

const APP_ALIASES = {
  'ms-paint': 'mspaint',
  'ms paint': 'mspaint',
  'microsoft paint': 'mspaint',
  'microsoft-paint': 'mspaint',
  'vs code': 'vscode',
  'vs-code': 'vscode',
  'visual studio code': 'vscode',
  code: 'vscode',
  'google chrome': 'chrome',
  'microsoft edge': 'edge',
  'brave browser': 'brave',
  'file explorer': 'explorer',
  files: 'explorer',
  calc: 'calculator',
  'google mail': 'gmail',
  'google docs': 'docs',
  'google sheets': 'sheets',
  'google slides': 'slides',
  'google drive': 'drive',
  'google calendar': 'calendar',
  'whatsapp web': 'whatsapp',
  msexcel: 'excel',
  'ms excel': 'excel',
  'ms-excel': 'excel',
  'microsoft excel': 'excel',
  spreadsheet: 'excel',
  xlsx: 'excel',
  csv: 'excel',
  msword: 'word',
  'ms word': 'word',
  'microsoft word': 'word',
  winword: 'word',
  ppt: 'powerpoint',
  msppt: 'powerpoint',
  'microsoft powerpoint': 'powerpoint',
};

export async function executeOpenApp(appKey, browser = 'default') {
  const rawKey = String(appKey || '').toLowerCase().trim().replace(/\s+/g, ' ');
  if (isShellApp(rawKey)) {
    return {
      ok: false,
      summary: 'Blocked autonomous launch of system shell (cmd / PowerShell / Terminal) for your security.',
    };
  }
  const key = APP_ALIASES[rawKey] || APP_ALIASES[rawKey.replace(/[-_]+/g, ' ')] || rawKey.replace(/[-_\s]+/g, '');
  if (isShellApp(key)) {
    return {
      ok: false,
      summary: 'Blocked autonomous launch of system shell (cmd / PowerShell / Terminal) for your security.',
    };
  }
  const entry = APP_MAP[rawKey] || APP_MAP[key];
  if (!entry) {
    // Universal fallback: discover & launch ANY installed Windows Start Menu app automatically!
    const found = findInstalledApp(rawKey);
    if (found && found.path && !isShellApp(found.name)) {
      const out = await openExternal(found.path, 'default');
      return {
        ok: out.ok,
        action: 'open_app',
        target: found.name,
        summary: out.ok ? `Launched ${found.name}` : `Failed to launch ${found.name}`,
      };
    }
    return {
      ok: false,
      summary: `App "${rawKey}" not found in Start Menu or APP_MAP.`,
    };
  }
  if (entry.kind === 'url') {
    const out = await openExternal(entry.target, browser);
    const bNote = out.usedBrowser !== 'default' ? ` in ${out.usedBrowser}` : '';
    return { ok: out.ok, action: 'open_app', target: entry.target, browser: out.usedBrowser, summary: `Opened ${entry.label}${bNote}` };
  }
  if (entry.kind === 'browser') {
    const exe = firstExisting(BROWSER_PATHS[entry.browser]);
    if (!exe) return { ok: false, summary: `${entry.label} is not installed.` };
    const ok = await spawnDetached(exe, []);
    return { ok, action: 'open_app', target: entry.label, summary: ok ? `Launched ${entry.label}` : `Failed to launch ${entry.label}` };
  }
  if (entry.kind === 'ide') {
    return executeOpenInIde({ ide: entry.ide });
  }
  if (entry.kind === 'office') {
    const exe = firstExisting(OFFICE_PATHS[entry.app] || []);
    if (exe) {
      const ok = await spawnDetached(exe, []);
      return { ok, action: 'open_app', target: entry.label, summary: ok ? `Launched ${entry.label}` : `Failed to launch ${entry.label}` };
    }
    const out = await openExternal(entry.fallbackUrl, browser);
    return { ok: out.ok, action: 'open_app', target: entry.fallbackUrl, summary: `Opened web alternative for ${entry.label}` };
  }
  const ok = await spawnDetached(entry.cmd, entry.args);
  return { ok, action: 'open_app', target: entry.label, summary: ok ? `Launched ${entry.label}` : `Failed to launch ${entry.label}` };
}

export async function executeSearchWeb(query, browser = 'default') {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) return { ok: false, summary: 'Empty search query.' };
  const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const out = await openExternal(url, browser);
  const bNote = out.usedBrowser !== 'default' ? ` in ${out.usedBrowser}` : '';
  return { ok: out.ok, action: 'search_web', target: url, browser: out.usedBrowser, summary: `Searched Google for “${q}”${bNote}` };
}

export async function executeDraftEmail({ to, subject, body, browser = 'default' }) {
  const cleanTo = String(to || '').trim().slice(0, 120);
  const cleanSub = String(subject || '').trim().slice(0, 160);
  const cleanBody = String(body || '').trim().slice(0, 2000);
  const composeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanTo)}&su=${encodeURIComponent(cleanSub)}&body=${encodeURIComponent(cleanBody)}`;
  const out = await openExternal(composeUrl, browser);
  const bNote = out.usedBrowser !== 'default' ? ` in ${out.usedBrowser}` : '';
  return {
    ok: out.ok,
    action: 'draft_email',
    target: composeUrl,
    browser: out.usedBrowser,
    draft: { to: cleanTo, subject: cleanSub, body: cleanBody },
    summary: `Opened Gmail draft${bNote}: “${cleanSub || 'New message'}”`,
  };
}

export async function executeWriteCode({ filename, content, openInBrowser = true, browser = 'default', openInIde = '' }) {
  try {
    const { full, filename: safeName } = safeWorkspacePath(filename);
    fs.writeFileSync(full, String(content || ''), 'utf-8');
    let previewUrl = '';
    const notes = [`Created ${safeName}`];

    if (openInBrowser && (safeName.endsWith('.html') || safeName.endsWith('.svg'))) {
      previewUrl = `/workspace/${encodeURIComponent(safeName)}`;
      const url = `http://localhost:${process.env.KILI_ACTUAL_PORT || process.env.PORT || 4173}${previewUrl}`;
      const out = await openExternal(url, browser);
      if (out.usedBrowser !== 'default') notes.push(`opened in ${out.usedBrowser}`);
    } else if (openInBrowser && (safeName.endsWith('.csv') || safeName.endsWith('.tsv'))) {
      previewUrl = `/workspace/${encodeURIComponent(safeName)}`;
      const excelExe = firstExisting(OFFICE_PATHS.excel);
      if (excelExe) {
        const opened = await spawnDetached(excelExe, [full]);
        if (opened) notes.push('opened in Microsoft Excel');
      } else {
        const out = await openExternal(full, browser);
        if (out.ok) notes.push('opened spreadsheet');
      }
    }
    if (openInIde) {
      const ideRes = await executeOpenInIde({ filename: safeName, ide: openInIde });
      if (ideRes.ok) notes.push(`opened in ${openInIde}`);
    }
    return {
      ok: true,
      action: 'write_code',
      filename: safeName,
      path: full,
      previewUrl,
      codePreview: String(content || '').slice(0, 500),
      summary: notes.join(' · '),
    };
  } catch (err) {
    return { ok: false, summary: err instanceof Error ? err.message : 'Failed to write file' };
  }
}

/**
 * Safely runs a sandboxed .py or .js script inside agent_workspace/ (no shell interpolation, 12s timeout).
 */
export function executeRunCode({ filename, language = '' }) {
  return new Promise((resolve) => {
    let safeName;
    let full;
    try {
      const p = safeWorkspacePath(filename);
      safeName = p.filename;
      full = p.full;
    } catch (err) {
      resolve({ ok: false, summary: err instanceof Error ? err.message : 'Invalid path' });
      return;
    }
    if (!fs.existsSync(full)) {
      resolve({ ok: false, summary: `File ${safeName} not found in agent_workspace.` });
      return;
    }

    const ext = path.extname(safeName).toLowerCase();
    const usePy = language === 'python' || ext === '.py';
    const useNode = language === 'node' || language === 'javascript' || ext === '.js' || ext === '.mjs';
    if (!usePy && !useNode) {
      resolve({ ok: false, summary: `Only .py and .js/.mjs scripts can be executed directly (got ${ext || 'none'}).` });
      return;
    }

    const exe = usePy ? 'python' : process.execPath;
    const child = spawn(exe, [full], {
      cwd: AGENT_WORKSPACE,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill();
    }, 12000);

    child.stdout.on('data', (c) => { stdout = (stdout + c.toString('utf-8')).slice(0, 4000); });
    child.stderr.on('data', (c) => { stderr = (stderr + c.toString('utf-8')).slice(0, 2000); });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, summary: `Failed to start ${exe}: ${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && !killed,
        action: 'run_code',
        filename: safeName,
        exitCode: code,
        timedOut: killed,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        summary: killed
          ? `${safeName} timed out after 12s`
          : code === 0
            ? `Executed ${safeName} (exit 0)`
            : `${safeName} exited with code ${code}`,
      });
    });
  });
}

/**
 * Draw real artwork directly in MS Paint!
 * Supports two real modes:
 *  1. mode='python_art': writes a Pillow Python script inside agent_workspace/, renders a crisp PNG, and opens it directly in mspaint.exe!
 *  2. mode='strokes': launches MS Paint maximized and physically draws vector strokes live with Win32 mouse drag (Esc cancels anytime)!
 */
export async function executeDrawInPaint({ filename = 'painting.png', pythonScript = '', strokes = null }) {
  ensureWorkspace();
  if (pythonScript && typeof pythonScript === 'string' && pythonScript.trim().length > 20) {
    const safeImg = safeWorkspacePath(filename.endsWith('.png') ? filename : `${filename}.png`);
    const scriptName = safeImg.filename.replace(/\.png$/i, '_draw.py');
    const scriptPath = safeWorkspacePath(scriptName).full;
    const wrapped = [
      'import os',
      `OUT_PATH = r"${safeImg.full}"`,
      pythonScript,
      '',
    ].join('\n');
    fs.writeFileSync(scriptPath, wrapped, 'utf-8');
    const runRes = await executeRunCode({ filename: scriptName, language: 'python' });
    if (!fs.existsSync(safeImg.full)) {
      return {
        ok: false,
        action: 'draw_in_paint',
        stderr: runRes.stderr,
        summary: `Artwork script ran but did not create ${safeImg.filename}: ${runRes.stderr || runRes.summary}`,
      };
    }
    const opened = await spawnDetached('mspaint.exe', [safeImg.full]);
    return {
      ok: opened,
      action: 'draw_in_paint',
      filename: safeImg.filename,
      previewUrl: `/workspace/${encodeURIComponent(safeImg.filename)}`,
      summary: opened
        ? `Generated ${safeImg.filename} and opened it in MS Paint!`
        : `Generated ${safeImg.filename} (could not auto-launch MS Paint)`,
    };
  }

  if (Array.isArray(strokes) && strokes.length > 0) {
    const jsonPath = safeWorkspacePath('paint_strokes.json').full;
    fs.writeFileSync(jsonPath, JSON.stringify({ strokes }), 'utf-8');
    const ok = await spawnDetached('python', [PAINT_SCRIPT, jsonPath]);
    return {
      ok,
      action: 'draw_in_paint',
      summary: ok
        ? `Launched MS Paint and started drawing ${strokes.length} live strokes! (Press Esc to cancel.)`
        : 'Could not launch live MS Paint drawer.',
    };
  }

  const ok = await spawnDetached('mspaint.exe', []);
  return { ok, action: 'draw_in_paint', summary: ok ? 'Opened MS Paint' : 'Failed to open MS Paint' };
}

export function listWorkspaceFiles() {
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
        previewUrl:
          name.endsWith('.html') || name.endsWith('.svg') || name.endsWith('.png') || name.endsWith('.jpg')
            ? `/workspace/${encodeURIComponent(name)}`
            : undefined,
      };
    });
}
