/**
 * Manages the native Windows Python helper daemons for Skydive:
 *  1. desktop_helper.py  -> real full-screen capture + smooth Win32 mouse/keyboard/scroll/hotkey
 *  2. desktop_overlay.py -> transparent click-through always-on-top screen annotations & AI cursor
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HELPER_SCRIPT = path.join(__dirname, 'desktop_helper.py');
const OVERLAY_SCRIPT = path.join(__dirname, 'desktop_overlay.py');
const OCR_SCRIPT = path.join(__dirname, 'ocr_helper.ps1');

let helperProc = null;
let helperSeq = 1;
const helperPending = new Map();
let helperAvailable = process.platform === 'win32';
let helperLastError = null;

let ocrProc = null;
let ocrSeq = 1;
const ocrPending = new Map();

let overlayProc = null;
let overlayEnabled = false;

function rejectAllPending(reason) {
  for (const [, entry] of helperPending) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  helperPending.clear();
}

function ensureHelper() {
  if (!helperAvailable) {
    throw new Error(helperLastError || 'Windows desktop helper is unavailable on this platform');
  }
  if (helperProc && !helperProc.killed && helperProc.exitCode === null) {
    return helperProc;
  }
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  const child = spawn(pythonCmd, ['-u', HELPER_SCRIPT], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      const pending = helperPending.get(msg.id);
      if (pending) {
        clearTimeout(pending.timer);
        helperPending.delete(msg.id);
        pending.resolve(msg);
      }
    } catch {
      // Ignore non-JSON noise
    }
  });

  child.stderr.on('data', (chunk) => {
    helperLastError = chunk.toString('utf-8').trim().slice(0, 240);
  });

  child.on('error', (err) => {
    helperAvailable = false;
    helperLastError = err.message;
    rejectAllPending(err.message);
    helperProc = null;
  });

  child.on('exit', () => {
    rejectAllPending('Desktop helper exited');
    helperProc = null;
  });

  helperProc = child;
  return child;
}

function sendHelper(payload, timeoutMs = 8000) {
  const proc = ensureHelper();
  const id = helperSeq++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      helperPending.delete(id);
      reject(new Error('Desktop helper command timed out'));
    }, timeoutMs);
    helperPending.set(id, { resolve, reject, timer });
    proc.stdin.write(JSON.stringify({ ...payload, id }) + '\n', 'utf-8');
  });
}

function ensureOverlay() {
  if (process.platform !== 'win32') return null;
  if (overlayProc && !overlayProc.killed && overlayProc.exitCode === null) {
    return overlayProc;
  }
  const child = spawn('python', ['-u', OVERLAY_SCRIPT], {
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true,
  });
  child.on('exit', () => {
    overlayProc = null;
    overlayEnabled = false;
  });
  child.on('error', () => {
    overlayProc = null;
    overlayEnabled = false;
  });
  overlayProc = child;
  overlayEnabled = true;
  return child;
}

function sendOverlay(msg) {
  const proc = overlayProc && !overlayProc.killed ? overlayProc : msg.cmd === 'render' || msg.cmd === 'status' ? ensureOverlay() : null;
  if (!proc || !proc.stdin.writable) return false;
  try {
    proc.stdin.write(JSON.stringify(msg) + '\n', 'utf-8');
    return true;
  } catch {
    return false;
  }
}

export function getDriverStatus() {
  return {
    platform: process.platform,
    desktopControlAvailable: helperAvailable,
    overlayRunning: Boolean(overlayProc && !overlayProc.killed && overlayEnabled),
    error: helperLastError,
  };
}

function ensureOcr() {
  if (process.platform !== 'win32') return null;
  if (ocrProc && !ocrProc.killed && ocrProc.exitCode === null) return ocrProc;
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', OCR_SCRIPT],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
  );
  child.stdin.setDefaultEncoding?.('utf-8');
  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      const p = ocrPending.get(msg.id);
      if (p) {
        clearTimeout(p.timer);
        ocrPending.delete(msg.id);
        p.resolve(msg);
      }
    } catch {
      // ignore non-JSON
    }
  });
  child.on('exit', () => {
    for (const [, p] of ocrPending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, elements: [] });
    }
    ocrPending.clear();
    ocrProc = null;
  });
  ocrProc = child;
  return child;
}

export function warmDesktopHelpers() {
  if (process.platform !== 'win32') return;
  try {
    ensureHelper();
    ensureOcr();
  } catch {
    // non-fatal
  }
}

export async function runScreenOcr({ path: imgPath, sw, sh }) {
  if (!imgPath || process.platform !== 'win32') return { ok: false, elements: [] };
  const proc = ensureOcr();
  if (!proc || !proc.stdin.writable) return { ok: false, elements: [] };
  const id = ocrSeq++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ocrPending.delete(id);
      resolve({ ok: false, elements: [], timeout: true });
    }, 6000);
    ocrPending.set(id, { resolve, timer });
    proc.stdin.write(JSON.stringify({ id, path: imgPath, sw, sh }) + '\r\n', 'utf-8');
  });
}

export async function captureDesktop(opts = {}) {
  return sendHelper(
    {
      cmd: 'capture',
      maxWidth: opts.maxWidth || 960,
      quality: opts.quality || 64,
      skipIfUnchanged: Boolean(opts.skipIfUnchanged),
      saveForOcr: Boolean(opts.saveForOcr),
    },
    4500,
  );
}

export async function cropImageRegion({ imageBase64, x, y, w, h }) {
  return sendHelper({ cmd: 'crop', imageBase64, x, y, w, h }, 4000);
}

export async function getUiTree(limit = 32) {
  return sendHelper({ cmd: 'ui_tree', limit }, 2500);
}

export async function listWindows(limit = 16) {
  return sendHelper({ cmd: 'list_windows', limit }, 2000);
}

export async function focusWindow(query) {
  return sendHelper({ cmd: 'focus_window', query: String(query || '').slice(0, 80) }, 2500);
}

export async function windowAction(query, op) {
  return sendHelper(
    { cmd: 'window_action', query: String(query || '').slice(0, 80), op: String(op || '').toLowerCase() },
    2500,
  );
}

export async function runDesktopAction(actionPayload) {
  return sendHelper(actionPayload, 8000);
}

export function pushDesktopOverlay({ overlays = [], cursor = null, statusText = '', active = true, ttlSeconds = 6 }) {
  return sendOverlay({
    cmd: 'render',
    active,
    statusText,
    overlays,
    cursor,
    ttlSeconds,
  });
}

export function setOverlayStatus({ active, statusText = '' }) {
  if (!active && !overlayProc) return true;
  return sendOverlay({ cmd: 'status', active, statusText });
}

export function clearDesktopOverlay({ keepActive = false, statusText = '' } = {}) {
  if (!overlayProc) return true;
  return sendOverlay({ cmd: 'clear', active: keepActive, statusText });
}

export function shutdownDesktopHelpers() {
  if (helperProc) {
    try {
      helperProc.stdin.write(JSON.stringify({ id: 0, cmd: 'quit' }) + '\n');
    } catch {
      // ignore
    }
    try {
      helperProc.kill();
    } catch {
      // ignore
    }
    helperProc = null;
  }
  if (ocrProc) {
    try {
      ocrProc.stdin.write(JSON.stringify({ id: 0, cmd: 'quit' }) + '\n');
    } catch {
      // ignore
    }
    try {
      ocrProc.kill();
    } catch {
      // ignore
    }
    ocrProc = null;
  }
  if (overlayProc) {
    try {
      overlayProc.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
    } catch {
      // ignore
    }
    try {
      overlayProc.kill();
    } catch {
      // ignore
    }
    overlayProc = null;
    overlayEnabled = false;
  }
}

process.on('exit', shutdownDesktopHelpers);
process.on('SIGINT', () => {
  shutdownDesktopHelpers();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdownDesktopHelpers();
  process.exit(0);
});
