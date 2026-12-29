/**
 * kili · Chrome DevTools Protocol (CDP) Fast-Path Driver (server/cdpDriver.mjs)
 * Zero npm packages — uses Node.js 24's built-in WebSocket to operate real Chrome/Edge
 * deterministically at ~20ms per action (exact DOM buttons, inputs, Gmail accounts & URLs).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CDP_PORT = Number(process.env.KILI_CDP_PORT) || 9222;
const CDP_BASE = `http://127.0.0.1:${CDP_PORT}`;

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

export async function probeCdp(timeoutMs = 350) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${CDP_BASE}/json/list`, { signal: ctrl.signal });
    if (!res.ok) return { available: false, tabs: [] };
    const list = await res.json();
    const pages = Array.isArray(list) ? list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl) : [];
    return {
      available: pages.length > 0,
      port: CDP_PORT,
      tabs: pages.map((p) => ({
        id: p.id,
        title: String(p.title || '').slice(0, 80),
        url: String(p.url || '').slice(0, 200),
        wsUrl: p.webSocketDebuggerUrl,
      })),
    };
  } catch {
    return { available: false, port: CDP_PORT, tabs: [] };
  } finally {
    clearTimeout(timer);
  }
}

function isIgnoredCdpUrl(rawUrl) {
  const u = String(rawUrl || '').toLowerCase();
  if (!u) return true;
  if (/^(chrome|edge|brave|devtools|chrome-extension|about|view-source):/.test(u)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1):(4173|5173)(\/|$)/.test(u)) return true;
  if (/^https?:\/\/kili-seven\.vercel\.app(\/|$)/.test(u)) return true;
  return false;
}

function pickBestCdpTab(tabs) {
  if (!Array.isArray(tabs) || !tabs.length) return null;
  return tabs.find((t) => !isIgnoredCdpUrl(t.url)) || null;
}

function normalizeSafeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/^(javascript|file|data|vbscript):/i.test(trimmed)) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export async function launchDebugChrome(startUrl = 'https://mail.google.com') {
  if (process.platform !== 'win32') return { ok: false, error: 'Win32 Chrome launcher only' };
  const safeUrl = normalizeSafeUrl(startUrl) || 'https://mail.google.com';
  const existing = await probeCdp(350);
  if (existing.available) {
    return { ok: true, alreadyRunning: true, port: CDP_PORT, tabs: existing.tabs.length, url: safeUrl };
  }
  const exe = CHROME_CANDIDATES.find((p) => p && fs.existsSync(p));
  if (!exe) return { ok: false, error: 'Chrome/Edge not found' };
  const profileDir = path.join(os.homedir(), '.kili-chrome-pilot');
  try {
    const child = spawn(
      exe,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        safeUrl,
      ],
      { detached: true, stdio: 'ignore' },
    );
    child.unref();
    return { ok: true, port: CDP_PORT, exe: path.basename(exe), url: safeUrl };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to launch browser' };
  }
}

async function withPageCdp(wsUrl, fn, timeoutMs = 4500) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const cleanup = () => {
    for (const [, p] of pending) {
      clearTimeout(p.t);
      p.rej(new Error('CDP closed'));
    }
    pending.clear();
    try { ws.close(); } catch { /* ignore */ }
  };

  await new Promise((res, rej) => {
    const t = setTimeout(() => { cleanup(); rej(new Error('CDP connect timeout')); }, timeoutMs);
    ws.onopen = () => { clearTimeout(t); res(); };
    ws.onerror = () => { clearTimeout(t); rej(new Error('CDP socket error')); };
  });

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      const p = pending.get(msg.id);
      if (p) {
        clearTimeout(p.t);
        pending.delete(msg.id);
        if (msg.error) p.rej(new Error(msg.error.message || 'CDP error'));
        else p.res(msg.result);
      }
    } catch {
      // ignore
    }
  };

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      const t = setTimeout(() => {
        pending.delete(id);
        rej(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      pending.set(id, { res, rej, t });
      ws.send(JSON.stringify({ id, method, params }));
    });

  try {
    return await fn(send);
  } finally {
    cleanup();
  }
}

/**
 * Returns crisp DOM map of visible interactive elements in ~20ms!
 * Lets Sarvam plan 100% deterministic clicks & inputs without pixel guessing.
 */
export async function getCdpDomMap(maxItems = 32) {
  const t0 = Date.now();
  const probe = await probeCdp();
  if (!probe.available) return { ok: false, elements: [], url: '', title: '', ms: Date.now() - t0 };
  const page = pickBestCdpTab(probe.tabs);
  if (!page) return { ok: false, elements: [], url: '', title: '', error: 'Only kili/system tab open', ms: Date.now() - t0 };
  try {
    const out = await withPageCdp(page.wsUrl, async (send) => {
      const evalRes = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const vw = window.innerWidth || 1, vh = window.innerHeight || 1;
          const nodes = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="tab"],[contenteditable="true"]'));
          const items = [];
          for (const el of nodes) {
            if (items.length >= ${maxItems}) break;
            const r = el.getBoundingClientRect();
            if (r.width < 12 || r.height < 12 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
            const st = getComputedStyle(el);
            if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.1) continue;
            const label = (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.innerText || el.value || el.name || '').replace(/\\s+/g, ' ').trim().slice(0, 56);
            if (!label && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') continue;
            const tag = el.tagName.toLowerCase();
            const idSel = el.id ? '#' + CSS.escape(el.id) : '';
            const aria = el.getAttribute('aria-label');
            const selector = idSel || (aria ? tag + '[aria-label="' + aria.replace(/"/g, '\\\\"') + '"]' : '');
            items.push({
              tag,
              label,
              selector,
              type: el.getAttribute('type') || undefined,
              x: Math.round(((r.left + r.width / 2) / vw) * 1000),
              y: Math.round(((r.top + r.height / 2) / vh) * 1000),
            });
          }
          return { url: location.href, title: document.title, elements: items };
        })()`,
      });
      return evalRes?.result?.value || { url: page.url, title: page.title, elements: [] };
    });
    return { ok: true, ...out, tabId: page.id, ms: Date.now() - t0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'CDP DOM read failed', elements: [], ms: Date.now() - t0 };
  }
}

export async function listCdpTabs() {
  const probe = await probeCdp();
  if (!probe.available) return { ok: false, tabs: [] };
  return {
    ok: true,
    tabs: probe.tabs
      .filter((t) => !isIgnoredCdpUrl(t.url))
      .map((t, idx) => ({ index: idx, id: t.id, title: t.title, url: t.url })),
  };
}

export async function switchCdpTab(query) {
  const probe = await probeCdp();
  if (!probe.available) return { ok: false, error: 'Chrome debug port not connected.' };
  const q = String(query || '').toLowerCase().trim();
  const target = probe.tabs.find(
    (t) => !isIgnoredCdpUrl(t.url) && (t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)),
  );
  if (!target) return { ok: false, error: `No tab matching "${query}"` };
  try {
    const res = await fetch(`${CDP_BASE}/json/activate/${encodeURIComponent(target.id)}`);
    return { ok: res.ok, title: target.title, url: target.url };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Tab switch failed' };
  }
}

export async function runCdpAction(cmd) {
  const action = String(cmd.action || '').toLowerCase();
  if (action === 'cdp_switch_tab') {
    return switchCdpTab(cmd.target || cmd.label || cmd.title || '');
  }
  const probe = await probeCdp();
  if (!probe.available) return { ok: false, error: 'Chrome debug port not connected (launch via Skydive Pilot).' };
  const page = pickBestCdpTab(probe.tabs) || (String(cmd.action || '').toLowerCase() === 'cdp_navigate' ? probe.tabs[0] : null);
  if (!page) return { ok: false, error: 'No non-kili web tab open in Debug Chrome.' };

  return withPageCdp(page.wsUrl, async (send) => {
    if (action === 'cdp_navigate') {
      const safeUrl = normalizeSafeUrl(cmd.url);
      if (!safeUrl) return { ok: false, error: 'Blocked unsafe or invalid URL' };
      await send('Page.navigate', { url: safeUrl });
      return { ok: true, action, url: safeUrl };
    }
    if (action === 'cdp_click') {
      const target = String(cmd.selector || cmd.target || cmd.label || '');
      const res = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const q = ${JSON.stringify(target)};
          let el = null;
          if (q.startsWith('#') || q.includes('[')) { try { el = document.querySelector(q); } catch {} }
          if (!el) {
            const low = q.toLowerCase();
            const cands = Array.from(document.querySelectorAll('a,button,input,[role="button"],[role="tab"],[contenteditable="true"]'));
            el = cands.find((n) => ((n.getAttribute('aria-label') || n.innerText || n.value || n.placeholder || '').toLowerCase().includes(low)));
          }
          if (!el) return { ok: false, error: 'Element not found: ' + q };
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
          el.click();
          return { ok: true, text: (el.innerText || el.getAttribute('aria-label') || q).slice(0, 40) };
        })()`,
      });
      return res?.result?.value || { ok: false, error: 'Click eval failed' };
    }
    if (action === 'cdp_type') {
      const target = String(cmd.selector || cmd.target || cmd.label || '');
      const text = String(cmd.text || '');
      const enter = Boolean(cmd.pressEnter);
      const res = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const q = ${JSON.stringify(target)};
          let el = null;
          if (q && (q.startsWith('#') || q.includes('['))) { try { el = document.querySelector(q); } catch {} }
          if (!el && q) {
            const low = q.toLowerCase();
            el = Array.from(document.querySelectorAll('input,textarea,[contenteditable="true"]')).find((n) => ((n.getAttribute('aria-label') || n.placeholder || n.name || '').toLowerCase().includes(low)));
          }
          if (!el) el = document.activeElement;
          if (!el) return { ok: false, error: 'Input not found' };
          el.focus();
          if (el.isContentEditable) {
            document.execCommand('insertText', false, ${JSON.stringify(text)});
          } else {
            const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
            if (setter) setter.call(el, ${JSON.stringify(text)});
            else el.value = ${JSON.stringify(text)};
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return { ok: true, length: ${text.length} };
        })()`,
      });
      if (enter && res?.result?.value?.ok) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      }
      return res?.result?.value || { ok: false, error: 'Type eval failed' };
    }
    return { ok: false, error: `Unknown CDP action: ${action}` };
  });
}
