/**
 * kili · TANDEM v2 — Hyperintelligent Auto-Routing SSE Engine (server/tandemEngine.mjs)
 *
 * One simple prompt in -> chooses the smartest strategy automatically:
 *   - ANSWER   : Screen Q&A, invoice/GST checks, error analysis, phishing/safety triage (never touches mouse!)
 *   - CREATE   : Writes real HTML/CSV/MD/code deliverables, pre-fills Gmail drafts, runs web searches, saves memory
 *   - AUTOMATE : Multi-step Chrome CDP + Win32 GUI execution with live mission checklist & self-critique recovery
 *
 * Orchestrates 5 live-benchmarked Sarvam models IN TANDEM inside ONE SSE stream:
 *   - gemma4                              (~500ms) : instant 1-line eyes narration + fast JSON fallback
 *   - clef                                (~475ms) : calibrated done/blocker/safety gate
 *   - glm5.3-flash                        (~400ms) : rapid Chrome CDP DOM & text reasoning
 *   - qwen38-27b                          (~1.2s)  : primary GUI grounding & screen Q&A
 *   - deepseekv4.1-flash-1017-interactive (~1.5s)  : deep screen analysis & self-critique recovery planner
 */
import crypto from 'node:crypto';
import {
  executeDraftEmail,
  executeDrawInPaint,
  executeOpenApp,
  executeOpenInIde,
  executeOpenUrl,
  executeSearchWeb,
  executeWriteCode,
} from './agentActions.mjs';
import { getCdpDomMap, listCdpTabs, runCdpAction } from './cdpDriver.mjs';
import {
  captureDesktop,
  clearDesktopOverlay,
  focusWindow,
  getUiTree,
  listWindows,
  pushDesktopOverlay,
  runDesktopAction,
  runScreenOcr,
  windowAction,
} from './desktopDriver.mjs';
import { appendTurn, getMemoryContext, rememberFact } from './memoryStore.mjs';
import { suggestAppsForGoal } from './osCatalog.mjs';
import { recordAudit } from './safetyNet.mjs';
import {
  checkCredentialPrompt,
  checkUnsafeAction,
  isHighImpactLabel,
  isKiliWindow as isSelfWindow,
  isLocalIpPrompt,
} from './secretGuard.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';
const ALLOWED_ACTIONS = new Set([
  'cdp_click',
  'cdp_type',
  'cdp_navigate',
  'cdp_switch_tab',
  'click',
  'double_click',
  'right_click',
  'move',
  'type',
  'hotkey',
  'scroll',
  'open_app',
  'focus_window',
  'window_action',
  'click_text',
  'read_screen',
  'save_note',
  'open_url',
  'open_ide',
  'search_web',
  'draft_email',
  'write_file',
  'draw_in_paint',
  'remember',
  'wait',
]);
const COORD_ACTIONS = new Set(['click', 'double_click', 'right_click', 'move']);
const _recentGoals = new Map();
const _recentNoOpSigs = new Map();
let _persistedStitchNotes = [];
let _persistedStitchTs = 0;

function recordNoOpSig(sig) {
  const now = Date.now();
  _recentNoOpSigs.set(sig, now);
  if (_recentNoOpSigs.size > 60) {
    for (const [k, ts] of _recentNoOpSigs) {
      if (now - ts > 45000) _recentNoOpSigs.delete(k);
    }
  }
}

function getActiveNoOpSigs(windowMs = 20000) {
  const now = Date.now();
  const out = [];
  for (const [k, ts] of _recentNoOpSigs) {
    if (now - ts < windowMs) out.push(k);
  }
  return out;
}

function computeThumbDiffPct(b64A, b64B) {
  if (!b64A || !b64B) return null;
  const a = Buffer.from(b64A, 'base64');
  const b = Buffer.from(b64B, 'base64');
  if (a.length < 3 || a.length !== b.length) return null;
  const pixels = Math.floor(a.length / 3);
  let changed = 0;
  for (let i = 0; i < pixels * 3; i += 3) {
    const delta = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    if (delta >= 18) changed++;
  }
  return Math.round((changed / pixels) * 1000) / 10;
}

function getSharedStitchNotes() {
  if (Date.now() - _persistedStitchTs > 5 * 60 * 1000) {
    _persistedStitchNotes = [];
  }
  return _persistedStitchNotes;
}

function pushSharedStitchNote(txt) {
  const clean = String(txt || '').trim().slice(0, 900);
  if (!clean) return;
  if (Date.now() - _persistedStitchTs > 5 * 60 * 1000) _persistedStitchNotes = [];
  _persistedStitchTs = Date.now();
  _persistedStitchNotes.push(clean);
  if (_persistedStitchNotes.length > 6) _persistedStitchNotes.shift();
}

function isAmbientNoiseOrDup(goal) {
  const clean = String(goal || '').trim();
  const low = clean.toLowerCase().replace(/[.,!?;:"'`~।]/g, '').replace(/\s+/g, ' ').trim();
  if (!low) return 'empty_goal';
  // English, Malayalam, Hindi, and Manglish ambient 1-word filler / background talk
  if (/^(ok|okay|yeah|yep|yup|no|nope|um|uh|hmm|hm|wait|stop|cool|nice|alright|sure|thanks|thank you|hello|hi|hey|i can|kutta|uppa|appuppa|apu pa|appa|amma|illa|illaa|aah|ha|hmm)$/.test(low)) {
    return 'filler';
  }
  if (/^(അമ്മ|ഇല്ല|ഉപ്പ|അപ്പൂപ്പ|അപ്പൂപ്പാ|കുട്ടാ|ആ|ഹ|ഹലോ|അതെ|നന്ദി|ओके|हाँ|नहीं|अरे|अच्छा|ठीक|हैलो|अम्मा)$/.test(low)) {
    return 'filler';
  }
  const now = Date.now();
  const prev = _recentGoals.get(low);
  if (prev && now - prev < 4000) return 'duplicate_utterance';
  _recentGoals.set(low, now);
  if (_recentGoals.size > 40) {
    for (const [k, ts] of _recentGoals) {
      if (now - ts > 15000) _recentGoals.delete(k);
    }
  }
  return '';
}

function sseWrite(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // client disconnected
  }
}

function ssePing(res) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(': keepalive\n\n');
  } catch {
    // client disconnected
  }
}

function hexHamming(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

function fallbackHash(b64) {
  if (!b64) return '';
  return crypto.createHash('sha1').update(b64.slice(0, 4000)).update(b64.slice(-4000)).digest('hex').slice(0, 12);
}

function parseJson(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s !== -1 && e > s) {
    try {
      return JSON.parse(cleaned.slice(s, e + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeSafeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/^(about:blank|chrome:\/\/newtab|edge:\/\/newtab|brave:\/\/newtab)$/i.test(trimmed)) {
    return 'https://www.google.com';
  }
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

function isKiliWindow(title) {
  return isSelfWindow(title);
}

function isPureQuestionGoal(goal) {
  const g = goal.trim().toLowerCase();
  if (/\b(click|open|launch|type|press|draft|write|build|create|make|save|search|google|remember|switch|scroll|go to|navigate|draw|paint|show me)\b/.test(g) && !/\bhow to make\b/.test(g)) {
    return false;
  }
  if (/\b(joke|recipe|story|how to make|meaning|translate|പറ|തമാശ|ജോക്ക്)\b/i.test(g)) return true;
  return /^(what|whats|what's|who|where|when|why|how|explain|describe|inspect|read|check|review|summarize|audit|analyze|analyse|is this|is it|tell me)\b/.test(g) || g.endsWith('?');
}

function isDangerousAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') {
    const keys = Array.isArray(act.keys) ? act.keys.join('+').toLowerCase() : String(act.keys || '').toLowerCase();
    if (/alt\+f4|win\+r|win\+l|ctrl\+alt\+del|ctrl\+shift\+esc|ctrl\+w/.test(keys)) return true;
  }
  if (a === 'window_action' && String(act.op || '').toLowerCase() === 'close') return true;
  if (a === 'type' && act.pressEnter && /\b(delete|drop table|rm -rf|format |shutdown|pay|confirm order|send money)\b/i.test(String(act.text || ''))) {
    return true;
  }
  if (a === 'write_file' && /\.(bat|cmd|ps1|vbs|exe|sh)$/i.test(String(act.filename || ''))) {
    return true;
  }
  if ((a === 'cdp_navigate' || a === 'open_url') && !normalizeSafeUrl(act.url)) return true;
  return false;
}

function sanitizeAction(raw, { hasCdp, activeWindowTitle }) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'malformed' };
  let action = String(raw.action || '').toLowerCase().trim();
  if (action === 'left_click') action = 'click';
  if (action === 'press_hotkey') action = 'hotkey';
  if (action === 'launch_app') action = 'open_app';
  if (action === 'switch_window' || action === 'activate_window') action = 'focus_window';
  if (action === 'switch_tab' || action === 'cdp_tab') action = 'cdp_switch_tab';
  if (action === 'write_code' || action === 'create_file' || action === 'save_file') action = 'write_file';
  if (action === 'draw' || action === 'paint' || action === 'draw_paint') action = 'draw_in_paint';
  if (action === 'compose_email' || action === 'email') action = 'draft_email';
  if (action === 'google' || action === 'search') action = 'search_web';
  if (!ALLOWED_ACTIONS.has(action)) return { ok: false, reason: `unsupported:${action}` };

  const unsafeReason = checkUnsafeAction({ ...raw, action });
  if (unsafeReason) return { ok: false, reason: 'blocked_security', detail: unsafeReason };

  if (COORD_ACTIONS.has(action)) {
    if (isKiliWindow(activeWindowTitle)) return { ok: false, reason: 'blocked_self_window' };
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 2 || x > 998 || y < 2 || y > 998) {
      return { ok: false, reason: 'invalid_coords' };
    }
    return { ok: true, action: { action, x: Math.round(x), y: Math.round(y) } };
  }

  if (action === 'open_url' || action === 'cdp_navigate') {
    const safeUrl = normalizeSafeUrl(raw.url);
    if (!safeUrl) return { ok: false, reason: 'unsafe_url' };
    if (action === 'open_url' && hasCdp) {
      return { ok: true, action: { action: 'cdp_navigate', url: safeUrl } };
    }
    return { ok: true, action: { action, url: safeUrl, browser: raw.browser === 'edge' ? 'edge' : 'chrome' } };
  }

  if (action === 'open_app') {
    const app = String(raw.app || raw.target || '').trim().slice(0, 64);
    if (!app) return { ok: false, reason: 'missing_app' };
    return { ok: true, action: { action, app } };
  }

  if (action === 'focus_window') {
    const target = String(raw.target || raw.title || raw.app || raw.label || '').trim().slice(0, 80);
    if (!target) return { ok: false, reason: 'missing_window' };
    return { ok: true, action: { action, target } };
  }

  if (action === 'window_action') {
    const op = String(raw.op || raw.operation || '').toLowerCase().trim();
    if (!['minimize', 'maximize', 'restore', 'close'].includes(op)) return { ok: false, reason: 'invalid_op' };
    return { ok: true, action: { action, op, target: String(raw.target || raw.title || raw.app || '').trim().slice(0, 80) } };
  }

  if (action === 'click_text') {
    const label = String(raw.label || raw.text || raw.target || '').trim().slice(0, 80);
    if (!label) return { ok: false, reason: 'missing_label' };
    const clickType = ['click', 'double_click', 'right_click'].includes(raw.clickType) ? raw.clickType : 'click';
    return { ok: true, action: { action, label, clickType } };
  }

  if (action === 'read_screen') {
    return { ok: true, action: { action } };
  }

  if (action === 'save_note') {
    const text = String(raw.text || raw.content || '').trim().slice(0, 1200);
    if (!text) return { ok: false, reason: 'missing_note' };
    return { ok: true, action: { action, text } };
  }

  if (action === 'open_ide') {
    return {
      ok: true,
      action: { action, filename: String(raw.filename || '').slice(0, 80), ide: raw.ide === 'cursor' ? 'cursor' : 'vscode' },
    };
  }

  if (action === 'search_web') {
    const query = String(raw.query || raw.text || '').trim().slice(0, 220);
    if (!query) return { ok: false, reason: 'missing_query' };
    return { ok: true, action: { action, query, browser: raw.browser === 'edge' ? 'edge' : 'chrome' } };
  }

  if (action === 'draft_email') {
    const subject = String(raw.subject || '').trim().slice(0, 160);
    const body = String(raw.body || raw.text || '').trim().slice(0, 3000);
    if (!subject && !body) return { ok: false, reason: 'missing_email_content' };
    return {
      ok: true,
      action: {
        action,
        to: String(raw.to || '').trim().slice(0, 160),
        subject: subject || 'Draft from kili',
        body,
        browser: raw.browser === 'edge' ? 'edge' : 'chrome',
      },
    };
  }

  if (action === 'write_file') {
    const content = String(raw.content || '');
    if (content.length < 4) return { ok: false, reason: 'empty_file' };
    const filename = String(raw.filename || 'kili_output.html').trim().slice(0, 64) || 'kili_output.html';
    return {
      ok: true,
      action: {
        action,
        filename,
        content: content.slice(0, 48000),
        openInBrowser: raw.openInBrowser !== false,
      },
    };
  }

  if (action === 'remember') {
    const fact = String(raw.fact || raw.text || '').trim().slice(0, 220);
    if (!fact) return { ok: false, reason: 'missing_fact' };
    return { ok: true, action: { action, fact } };
  }

  if (action === 'draw_in_paint') {
    const filename = String(raw.filename || 'kili_art.png').trim().slice(0, 64) || 'kili_art.png';
    const pythonScript = String(raw.pythonScript || raw.script || '').slice(0, 24000);
    const strokes = Array.isArray(raw.strokes) ? raw.strokes.slice(0, 200) : null;
    if (!pythonScript && (!strokes || !strokes.length)) return { ok: false, reason: 'missing_artwork' };
    return { ok: true, action: { action, filename, pythonScript, strokes } };
  }

  if (action === 'cdp_switch_tab') {
    const target = String(raw.target || raw.label || raw.title || '').trim().slice(0, 80);
    if (!target) return { ok: false, reason: 'missing_tab' };
    return { ok: true, action: { action, target } };
  }

  if (action === 'cdp_click') {
    const selector = String(raw.selector || '').trim().slice(0, 140);
    const label = String(raw.label || raw.target || '').trim().slice(0, 100);
    if (!selector && !label) return { ok: false, reason: 'missing_selector' };
    return { ok: true, action: { action, selector, label } };
  }

  if (action === 'cdp_type') {
    const text = String(raw.text || '').slice(0, 1200);
    if (!text) return { ok: false, reason: 'missing_text' };
    return {
      ok: true,
      action: {
        action,
        selector: String(raw.selector || '').trim().slice(0, 140),
        label: String(raw.label || raw.target || '').trim().slice(0, 100),
        text,
        pressEnter: Boolean(raw.pressEnter),
      },
    };
  }

  if (action === 'type') {
    const text = String(raw.text || '').slice(0, 1200);
    if (!text) return { ok: false, reason: 'missing_text' };
    return { ok: true, action: { action, text, pressEnter: Boolean(raw.pressEnter) } };
  }

  if (action === 'hotkey') {
    const keys = Array.isArray(raw.keys)
      ? raw.keys.map((k) => String(k).trim()).filter(Boolean).slice(0, 4)
      : String(raw.keys || '').split('+').map((k) => k.trim()).filter(Boolean).slice(0, 4);
    if (!keys.length) return { ok: false, reason: 'missing_keys' };
    return { ok: true, action: { action, keys } };
  }

  if (action === 'scroll') {
    const amount = Math.max(-1800, Math.min(1800, Number(raw.amount) || -480));
    const hasCoords = Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y));
    return {
      ok: true,
      action: hasCoords
        ? { action, x: Math.max(10, Math.min(990, Math.round(Number(raw.x)))), y: Math.max(10, Math.min(990, Math.round(Number(raw.y)))), amount }
        : { action, x: 500, y: 500, amount },
    };
  }

  if (action === 'wait') {
    return { ok: true, action: { action, ms: Math.max(100, Math.min(2000, Number(raw.ms) || 350)) } };
  }

  return { ok: false, reason: 'unhandled' };
}

function makeLinkedSignal(parentSignal, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
  const onParentAbort = () => ctrl.abort(new Error('client_aborted'));
  if (parentSignal?.aborted) {
    ctrl.abort(new Error('client_aborted'));
  } else {
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

async function runGemmaEyes(apiKey, imageBase64, goal, parentSignal) {
  const t0 = Date.now();
  const { signal, cleanup } = makeLinkedSignal(parentSignal, 4500);
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'api-subscription-key': apiKey },
      body: JSON.stringify({
        model: 'gemma4',
        temperature: 0.1,
        max_tokens: 64,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: `Goal: "${goal}". In max 10 crisp words, say what app/state is visible right now.` },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return { ok: false, text: '', ms: Date.now() - t0 };
    const data = await res.json();
    return {
      ok: true,
      text: String(data?.choices?.[0]?.message?.content || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      ms: Date.now() - t0,
    };
  } catch {
    return { ok: false, text: '', ms: Date.now() - t0 };
  } finally {
    cleanup();
  }
}

async function runClefGate(apiKey, imageBase64, goal, parentSignal) {
  const t0 = Date.now();
  const { signal, cleanup } = makeLinkedSignal(parentSignal, 4500);
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'api-subscription-key': apiKey, Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'clef',
        state: JSON.stringify({ goal: goal.slice(0, 200) }),
        images: [`data:image/jpeg;base64,${imageBase64}`],
        questions: {
          goal_done: {
            type: 'noul',
            instructions: 'Does the screen already show that the user goal is complete?',
          },
          blocked: {
            type: 'choice',
            instructions: 'Is there a blocker or safety risk on screen?',
            criteria: {
              clear: 'Normal screen ready for action',
              own_app: 'Showing kili localhost:4173 itself',
              popup_login: 'Login prompt, permission popup, captcha, or payment confirmation',
              error_dialog: 'Error message or crash dialog',
            },
          },
        },
      }),
    });
    if (!res.ok) return { ok: false, donePct: 0, state: 'clear', ms: Date.now() - t0 };
    const data = await res.json();
    return {
      ok: true,
      donePct: Math.round(Number(data?.answers?.goal_done?.probabilities?.yes ?? 0) * 100),
      state: data?.answers?.blocked?.choice || 'clear',
      ms: Date.now() - t0,
    };
  } catch {
    return { ok: false, donePct: 0, state: 'clear', ms: Date.now() - t0 };
  } finally {
    cleanup();
  }
}

async function callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, maxTokens, attempt = 1 }) {
  const t0 = Date.now();
  const useImg = Boolean(imageBase64) && model !== 'glm5.3-flash' && model !== 'glm5.3';
  const timeoutMs = model.includes('deepseek') ? 26000 : 16000;
  const { signal, cleanup } = makeLinkedSignal(parentSignal, timeoutMs);
  const content = useImg
    ? [
        { type: 'text', text: userPrompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      ]
    : userPrompt;
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'api-subscription-key': apiKey },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content },
        ],
        temperature: 0.12,
        max_tokens: maxTokens || (model.includes('deepseek') ? 2600 : 1800),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && attempt === 1 && !parentSignal?.aborted && (res.status === 429 || res.status === 502 || res.status === 503)) {
      cleanup();
      await new Promise((r) => setTimeout(r, 350 + Math.floor(Math.random() * 250)));
      if (parentSignal?.aborted) return { ok: false, model, ms: Date.now() - t0, parsed: null, raw: '', error: 'aborted' };
      return callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, maxTokens, attempt: 2 });
    }
    const raw = String(data?.choices?.[0]?.message?.content || '');
    return {
      ok: res.ok,
      model,
      ms: Date.now() - t0,
      parsed: parseJson(raw),
      raw,
      error: data?.error?.message || (!res.ok ? `HTTP ${res.status}` : undefined),
    };
  } catch (err) {
    const isAbort = parentSignal?.aborted;
    if (!isAbort && attempt === 1) {
      cleanup();
      await new Promise((r) => setTimeout(r, 250));
      if (!parentSignal?.aborted) {
        return callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, maxTokens, attempt: 2 });
      }
    }
    return {
      ok: false,
      model,
      ms: Date.now() - t0,
      parsed: null,
      raw: '',
      error: isAbort ? 'aborted' : err instanceof Error ? err.message : 'net error',
    };
  } finally {
    cleanup();
  }
}

async function runReadScreenOcr() {
  for (let attempt = 0; attempt < 2; attempt++) {
    const cap = await captureDesktop({ maxWidth: 1280, quality: 70, saveForOcr: true }).catch(() => ({ ok: false }));
    if (!cap?.ok || !cap.ocrPath) {
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    const ocr = await runScreenOcr({ path: cap.ocrPath, sw: cap.screenWidth || 1920, sh: cap.screenHeight || 1080 }).catch(() => ({ ok: false }));
    if (ocr?.ok && Array.isArray(ocr.elements)) {
      return { ok: true, elements: ocr.elements, windowTitle: cap.windowTitle || '' };
    }
    await new Promise((r) => setTimeout(r, 180));
  }
  return { ok: false, elements: [], error: 'OCR unavailable or timed out' };
}

function charBigrams(s) {
  const clean = String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i++) set.add(clean.slice(i, i + 2));
  return set;
}

function diceSim(a, b) {
  const ba = charBigrams(a);
  const bb = charBigrams(b);
  if (!ba.size || !bb.size) return 0;
  let inter = 0;
  for (const g of ba) if (bb.has(g)) inter++;
  return (2 * inter) / (ba.size + bb.size);
}

async function findTextOnScreen(label) {
  const ocr = await runReadScreenOcr();
  if (!ocr.ok || !ocr.elements.length) {
    return { ok: false, error: ocr.error || 'No readable text on screen' };
  }
  const rawQ = String(label || '').toLowerCase().trim();
  // Strip generic UI noun suffixes models often append ("Srihari profile card" -> "Srihari")
  const q = rawQ.replace(/\b(button|card|profile|icon|tab|link|menu|item|field|box|input|label)\b/g, '').replace(/\s+/g, ' ').trim() || rawQ;
  let best = null;
  let bestScore = 0;
  for (const el of ocr.elements) {
    const t = String(el.t || '').toLowerCase().trim();
    if (!t) continue;
    let score = 0;
    if (t === q || t === rawQ) score = 100;
    // Never allow 1-char punctuation (like "+") to substring-match unrelated text!
    else if (q.length >= 2 && t.includes(q)) score = 78 - Math.min(20, Math.abs(t.length - q.length));
    else if (q.length >= 3 && t.length >= 3 && q.includes(t)) score = 55;
    else if (q.length >= 3) {
      const sim = Math.max(diceSim(t, q), ...t.split(/\s+/).map((w) => diceSim(w, q)));
      if (sim >= 0.5) score = Math.round(sim * 70);
    }
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (!best || bestScore < 34) return { ok: false, error: `Text "${label}" not found on screen` };
  return { ok: true, x: best.x, y: best.y, matched: best.t };
}

async function execAction(act, ctx = {}) {
  const t = String(act?.action || '').toLowerCase();
  if (t === 'cdp_click' || t === 'cdp_type' || t === 'cdp_navigate' || t === 'cdp_switch_tab') return { result: await runCdpAction(act), artifact: null };
  if (t === 'open_app') return { result: await executeOpenApp(String(act.app || act.target || '')), artifact: null };
  if (t === 'focus_window') {
    const r = await focusWindow(String(act.target || act.title || act.app || ''));
    return { result: { ...r, summary: r.ok ? `Focused ${r.title}` : r.error }, artifact: null };
  }
  if (t === 'window_action') {
    const r = await windowAction(act.target || '', act.op);
    return { result: { ...r, summary: r.ok ? `${act.op}: ${r.title}` : r.error }, artifact: null };
  }
  if (t === 'click_text') {
    const found = await findTextOnScreen(act.label);
    if (!found.ok) return { result: found, artifact: null };
    if (ctx.announce) ctx.announce({ action: act.clickType || 'click', label: found.matched, x: found.x, y: found.y });
    await new Promise((r) => setTimeout(r, 220));
    const clickRes = await runDesktopAction({ action: act.clickType || 'click', x: found.x, y: found.y });
    return { result: { ...clickRes, summary: `Clicked "${found.matched}" at (${found.x},${found.y})` }, artifact: null };
  }
  if (t === 'read_screen') {
    const ocr = await runReadScreenOcr();
    if (!ocr.ok) return { result: { ok: false, error: ocr.error || 'OCR read failed' }, artifact: null };
    const lines = ocr.elements.map((e) => String(e.t || '')).filter(Boolean).slice(0, 45);
    const joined = lines.join(' | ').slice(0, 900);
    if (ctx.addNote && joined) ctx.addNote(`OCR(${ocr.windowTitle || 'screen'}): ${joined}`);
    return { result: { ok: true, summary: `Read ${lines.length} text lines` }, artifact: null };
  }
  if (t === 'save_note') {
    if (ctx.addNote) ctx.addNote(act.text);
    return { result: { ok: true, summary: `Stitched note (${act.text.length} chars)` }, artifact: null };
  }
  if (t === 'open_url') return { result: await executeOpenUrl(String(act.url || ''), act.browser || 'chrome'), artifact: null };
  if (t === 'open_ide') return { result: await executeOpenInIde({ filename: act.filename, ide: act.ide }), artifact: null };
  if (t === 'search_web') {
    const r = await executeSearchWeb(act.query, act.browser || 'chrome');
    return { result: r, artifact: r.ok ? { kind: 'search', label: `Search: ${act.query.slice(0, 32)}`, url: r.url } : null };
  }
  if (t === 'draft_email') {
    const r = await executeDraftEmail({ to: act.to, subject: act.subject, body: act.body, browser: act.browser || 'chrome' });
    return { result: r, artifact: r.ok ? { kind: 'email', label: `Draft: ${act.subject.slice(0, 34)}`, detail: act.to || 'Gmail Compose' } : null };
  }
  if (t === 'write_file') {
    const r = await executeWriteCode({ filename: act.filename, content: act.content, openInBrowser: act.openInBrowser !== false });
    return {
      result: r,
      artifact: r.ok ? { kind: 'file', label: r.filename || act.filename, url: `/workspace/${encodeURIComponent(r.filename || act.filename)}` } : null,
    };
  }
  if (t === 'remember') {
    const r = rememberFact(act.fact);
    return { result: { ok: Boolean(r?.ok), summary: `Remembered: ${act.fact}` }, artifact: { kind: 'memory', label: `Saved: ${act.fact.slice(0, 38)}` } };
  }
  if (t === 'draw_in_paint') {
    const r = await executeDrawInPaint({ filename: act.filename, pythonScript: act.pythonScript, strokes: act.strokes });
    return {
      result: r,
      artifact: r.ok && r.filename ? { kind: 'file', label: `Paint: ${r.filename}`, url: r.previewUrl } : null,
    };
  }
  if (['click', 'double_click', 'right_click', 'move', 'type', 'hotkey', 'scroll', 'wait'].includes(t)) {
    return { result: await runDesktopAction({ ...act, action: t }), artifact: null };
  }
  return { result: { ok: false, error: `Unsupported action: ${t}` }, artifact: null };
}

function actionSig(act) {
  const a = String(act?.action || '').toLowerCase();
  if (COORD_ACTIONS.has(a)) return `${a}(${Math.round(Number(act.x) / 12) * 12},${Math.round(Number(act.y) / 12) * 12})`;
  if (a === 'open_app') return `open_app:${String(act.app || '').toLowerCase()}`;
  if (a === 'focus_window') return `focus:${String(act.target || '').toLowerCase()}`;
  if (a === 'window_action') return `win_${act.op}:${String(act.target || 'active').toLowerCase()}`;
  if (a === 'click_text') return `${act.clickType || 'click'}_text:${String(act.label || '').toLowerCase()}`;
  if (a === 'read_screen') return `read_screen`;
  if (a === 'save_note') return `note:${String(act.text || '').slice(0, 20)}`;
  if (a === 'open_url' || a === 'cdp_navigate') return `${a}:${String(act.url || '').toLowerCase()}`;
  if (a === 'search_web') return `search:${String(act.query || '').toLowerCase().slice(0, 30)}`;
  if (a === 'write_file') return `file:${String(act.filename || '').toLowerCase()}`;
  if (a === 'draft_email') return `email:${String(act.subject || '').toLowerCase().slice(0, 30)}`;
  if (a === 'remember') return `mem:${String(act.fact || '').toLowerCase().slice(0, 30)}`;
  if (a === 'cdp_click') return `cdp_click:${String(act.selector || act.label || '').toLowerCase()}`;
  if (a === 'cdp_type') return `cdp_type:${String(act.selector || act.label || '').toLowerCase()}:${String(act.text || '').slice(0, 24)}`;
  return `${a}:${String(act.text || (Array.isArray(act.keys) ? act.keys.join('+') : act.keys) || '').slice(0, 24)}`;
}

function describeExecAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (COORD_ACTIONS.has(a)) return `${a}(${Math.round(Number(act.x))},${Math.round(Number(act.y))})`;
  return actionSig(act);
}

function describeAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') return `hotkey ${(Array.isArray(act.keys) ? act.keys.join('+') : act.keys)}`;
  if (a === 'open_url' || a === 'cdp_navigate') return `${a} ${String(act.url || '').slice(0, 50)}`;
  if (a === 'write_file') return `create script ${act.filename}`;
  if (a === 'type') return `type "${String(act.text || '').slice(0, 30)}"${act.pressEnter ? '+Enter' : ''}`;
  return actionSig(act);
}

/**
 * Persistent SSE Tandem Execution Loop — simple one-box input, hyperintelligent multi-model brain.
 */
export async function handleTandemStream({ req, res, apiKey, body }) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const streamAbort = new AbortController();
  let aborted = false;
  let didExecuteInput = false;
  let doneSent = false;

  const finish = (payload) => {
    if (doneSent) return;
    doneSent = true;
    sseWrite(res, 'done', payload);
  };

  const onDisconnect = () => {
    if (!res.writableEnded) {
      aborted = true;
      streamAbort.abort(new Error('client_disconnected'));
    }
  };
  res.on('close', onDisconnect);
  req.on('aborted', () => {
    aborted = true;
    streamAbort.abort(new Error('request_aborted'));
  });

  const keepalive = setInterval(() => ssePing(res), 10000);

  try {
    if (process.platform !== 'win32') {
      finish({
        reason: 'cloud_only',
        message: 'Live desktop control runs locally on Windows (`npm start`). All Business, Pulse, Records & Invoices tools work right here in the cloud.',
      });
      return;
    }

    const goal = String(body.goal || '').trim().slice(0, 700);
    const policy = ['guide', 'ask', 'act'].includes(body.policy) ? body.policy : 'act';
    const maxSteps = Math.max(1, Math.min(16, Number(body.maxSteps) || 12));

    const skipReason = isAmbientNoiseOrDup(goal);
    if (skipReason) {
      finish({ reason: skipReason, message: skipReason === 'empty_goal' ? 'Tell me anything to ask, draft, build, or automate.' : 'Listening — tell me what you need.' });
      return;
    }

    // Hard privacy & security guard BEFORE any screenshot or LLM call!
    const credBlock = checkCredentialPrompt(goal);
    if (credBlock) {
      sseWrite(res, 'answer', { text: credBlock, model: 'security-guard', safetyState: 'blocked' });
      recordAudit({ tool: 'security_guard', action: 'credential_block', detail: goal.slice(0, 80), risk: 'blocked', ok: true, durationMs: 0 });
      finish({ reason: 'security_blocked', message: credBlock });
      return;
    }

    if (isLocalIpPrompt(goal)) {
      const ipMsg = 'For security, I will not open cmd/PowerShell or run ipconfig autonomously. Open Windows Settings → Network & internet → Properties to view your IP safely.';
      sseWrite(res, 'answer', { text: ipMsg, model: 'security-guard', safetyState: 'blocked' });
      recordAudit({ tool: 'security_guard', action: 'ip_shell_block', detail: goal.slice(0, 80), risk: 'blocked', ok: true, durationMs: 0 });
      finish({ reason: 'security_blocked', message: ipMsg });
      return;
    }

    let memory = { recentTurns: [], facts: [] };
    try {
      memory = getMemoryContext();
      appendTurn('user', `[Tandem] ${goal}`);
    } catch {
      // non-fatal
    }

    const questionHint = isPureQuestionGoal(goal);
    const executedSigs = new Set();
    const stepNotes = [];
    const stitchNotes = [...getSharedStitchNotes()];
    let missionSteps = [];
    let stuckEscalated = false;
    let deepEscalated = false;

    const systemPrompt = [
      'You are kili — a general-purpose Windows desktop & web AI agent.',
      'Navigate ANY open window, installed app, or web page using these universal primitives:',
      '- click_text: EXACT OCR-grounded click/double_click/right_click on ANY visible button, menu, tab, or link text on screen! Pass the short visible text itself (e.g. "Srihari", NOT "Srihari profile card").',
      '- draw_in_paint: Render artwork PNG via Pillow pythonScript (saving to OUT_PATH) and open it directly in MS Paint in ONE step (do NOT open_app paint separately first!).',
      '- read_screen / save_note: Read visible text from the current window and store it in STITCH NOTES so you can switch to another app (Excel/Word/Notepad/Gmail) and stitch it there!',
      '- focus_window: Bring ANY already-open window from OPEN WINDOWS to the front before typing/clicking in it.',
      '- window_action: minimize / maximize / restore / close any non-kili window.',
      '- open_app: Launch ANY installed app on the PC (auto-discovers Start Menu shortcuts). Raw shells (cmd/PowerShell) are blocked.',
      '- open_url / search_web: Navigate directly in Chrome or open Google Search.',
      '- cdp_click / cdp_type / cdp_navigate / cdp_switch_tab: Exact DOM automation & tab switching when Chrome Debug is live.',
      '- click / double_click / right_click / type / hotkey / scroll / wait: General GUI interaction. Coordinates MUST be normalized 0..1000 (x: 0=left, 500=center, 1000=right; y: 0=top, 500=middle, 1000=bottom) — NOT image pixels!',
      '- For icon-only buttons (+, GIF, camera, close X), prefer keyboard shortcuts (e.g. Ctrl+M, Escape, Ctrl+W) or exact visible coords — NEVER pass 1-char symbols like "+" to click_text!',
      '- After open_url, ALWAYS wait for the page to load and click the specific input box before typing (never type blindly into a freshly opened URL).',
      '- Only call cdp_switch_tab / cdp_click / cdp_type when CHROME CDP elements or CHROME TABS are actually listed in context.',
      '- BATCH input flows in ONE step when obvious: e.g., [click_text("Search..."), wait(200), type("query", pressEnter:true)] instead of stopping after clicking the box!',
      '- write_file: Create real files (.html, .csv which opens in Excel, .md, .py) in agent_workspace/.',
      '- draft_email / draw_in_paint / remember / open_ide: General productivity helpers.',
      'ALWAYS make a crisp plan in "subgoals" on step 1 for multi-step jobs, and explain in "spoken" what you are clicking now and what comes next (e.g., "Clicking File, next Save As").',
      'Set "intent":"answer" for questions, jokes, explanations, or screen checks — answer warmly & directly in the EXACT SAME language the user spoke, with actions:[].',
      'If a screen is visually dense or you need deeper spatial reasoning before acting, set "need_deep":true and actions:[].',
      'NEVER target kili itself (localhost:4173 / 127.0.0.1:4173). NEVER repeat ALREADY TRIED actions. Once the request is satisfied, set done:true.',
      'Return ONLY raw JSON:',
      '{"intent":"answer|create|automate","need_deep":false,"thought":"what I see & plan next","spoken":"short live update: clicking X, next Y (in user language)","answer":"full reply in user language when intent=answer","subgoals":[],"done":false,"risk":"safe|confirm","cursor":{"label":""},"actions":[{"action":"click_text|read_screen|save_note|focus_window|window_action|open_app|open_url|search_web|cdp_click|cdp_type|cdp_navigate|click|double_click|right_click|type|hotkey|scroll|write_file|draft_email|draw_in_paint|remember|open_ide|wait","op":"","clickType":"click","target":"","app":"","url":"","query":"","selector":"","label":"","text":"","filename":"","content":"","pythonScript":"","to":"","subject":"","body":"","fact":"","browser":"chrome","pressEnter":false,"keys":[],"amount":-480,"ms":300}]}',
    ].join('\n');

    for (let step = 1; step <= maxSteps && !aborted; step++) {
      const stepT0 = Date.now();
      sseWrite(res, 'step_start', { step, maxSteps });

      // LANE 1: Parallel fast sensing (CDP + UIA + open windows + BitBlt)
      const senseT0 = Date.now();
      const [cdpDom, cdpTabs, uiTree, winRes, cap, ocrMap] = await Promise.all([
        getCdpDomMap(30).catch(() => ({ ok: false, elements: [], url: '', title: '', ms: 0 })),
        listCdpTabs().catch(() => ({ ok: false, tabs: [] })),
        getUiTree(28).catch(() => ({ ok: false, title: '', controls: [], ms: 0 })),
        listWindows(12).catch(() => ({ ok: false, windows: [] })),
        captureDesktop({ maxWidth: 1280, quality: 66 }).catch(() => ({ ok: false })),
        // On escalation (stuck or deep), give the model exact WinRT OCR text + (x,y) coordinates so it never guesses pixels!
        stuckEscalated || deepEscalated
          ? runReadScreenOcr().catch(() => ({ ok: false, elements: [] }))
          : Promise.resolve({ ok: false, elements: [] }),
      ]);
      if (aborted) break;

      const preDhash = cap?.dHash || '';
      const preThumbRgb = cap?.thumbRgbB64 || '';
      const preFallbackHash = fallbackHash(cap?.imageBase64);
      const preTitle = uiTree.title || cap?.windowTitle || '';
      const preCdpUrl = cdpDom.url || '';
      const hasCdp = Boolean(cdpDom.ok && cdpDom.elements.length >= 4);
      const openWins = Array.isArray(winRes?.windows) ? winRes.windows.map((w) => `${w.active ? '*' : ''}${w.title}`) : [];
      const appHints = suggestAppsForGoal(goal, 6);

      sseWrite(res, 'sense', {
        step,
        ms: Date.now() - senseT0,
        cdp: hasCdp,
        windowTitle: preTitle,
        controls: uiTree.controls?.length || 0,
        elements: cdpDom.elements?.length || 0,
      });

      if (!cap?.ok && !hasCdp && questionHint) {
        finish({ reason: 'capture_failed', message: 'Screen capture unavailable — run kili locally on Windows to inspect your screen.' });
        return;
      }

      const memTurns = (memory.recentTurns || []).slice(-6).map((t) => `${t.role === 'user' ? 'User' : 'kili'}: ${String(t.text || '').slice(0, 120)}`);
      const recoveryNote = stuckEscalated
        ? 'RECOVERY DIAGNOSIS: The previous action did not change the screen or errored. Diagnose WHY (wrong focus, popup blocking, scrolled off-screen, still loading, or better solved directly via write_file / draft_email / search_web / open_url) and choose a DIFFERENT strategy!'
        : '';

      const recentNoOps = getActiveNoOpSigs(20000);
      const userPrompt = [
        `USER REQUEST: ${goal}`,
        questionHint ? 'HINT: This looks like a screen question/analysis — prefer intent:"answer" with zero mouse actions.' : '',
        `SAFETY POLICY: ${policy}`,
        recoveryNote,
        recentNoOps.length ? `RECENT NO-OP ACTIONS (had zero screen effect — DO NOT REPEAT!): ${recentNoOps.join(', ')}` : '',
        memory.facts?.length ? `SAVED PREFERENCES/FACTS: ${memory.facts.slice(-8).join('; ')}` : '',
        stitchNotes.length ? `STITCH NOTES (from earlier steps in this run):\n${stitchNotes.slice(-4).join('\n')}` : '',
        memTurns.length ? `RECENT MEMORY:\n${memTurns.join('\n')}` : '',
        stepNotes.length ? `ALREADY TRIED:\n${stepNotes.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : '',
        `ACTIVE WINDOW: "${preTitle || 'unknown'}"`,
        openWins.length ? `OPEN WINDOWS (* = active): ${openWins.join(' | ')}` : '',
        cdpTabs.ok && cdpTabs.tabs.length > 1 ? `CHROME TABS: ${cdpTabs.tabs.slice(0, 8).map((t) => t.title).join(' | ')}` : '',
        appHints.length ? `MATCHING INSTALLED APPS: ${appHints.join(', ')}` : '',
        hasCdp ? `CHROME CDP (${preCdpUrl}):\n${JSON.stringify(cdpDom.elements.slice(0, 26))}` : 'CHROME CDP: not connected.',
        uiTree.ok && uiTree.controls.length ? `WIN32 CONTROLS:\n${JSON.stringify(uiTree.controls.slice(0, 20))}` : '',
        ocrMap.ok && ocrMap.elements?.length
          ? `EXACT OCR SCREEN MAP (0..1000 coords):\n${ocrMap.elements.slice(0, 42).map((e) => `${String(e.t).slice(0, 28)}@(${e.x},${e.y})`).join(' | ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      // LANES 2, 3, 4: GENERAL 2-SPEED SPECULATIVE PARALLEL INFERENCE!
      // Step 1 uses blazing-fast gemma4 (~600-850ms); auto-escalates to qwen38-27b -> deepseek-interactive on uncertainty or stall!
      const primaryModel = stuckEscalated
        ? 'deepseekv4.1-flash-1017-interactive'
        : deepEscalated
          ? 'qwen38-27b'
          : hasCdp && !questionHint
            ? 'glm5.3-flash'
            : 'gemma4';

      const eyesPromise = cap?.imageBase64
        ? runGemmaEyes(apiKey, cap.imageBase64, goal, streamAbort.signal).then((e) => {
            if (!aborted) sseWrite(res, 'eyes', { step, ...e });
            return e;
          })
        : Promise.resolve({ ok: false, text: '', ms: 0 });

      const gatePromise = cap?.imageBase64
        ? runClefGate(apiKey, cap.imageBase64, goal, streamAbort.signal).then((g) => {
            if (!aborted) sseWrite(res, 'gate', { step, ...g });
            return g;
          })
        : Promise.resolve({ ok: false, donePct: 0, state: 'clear', ms: 0 });

      const planPromise = callModelPlan({
        apiKey,
        model: primaryModel,
        systemPrompt,
        userPrompt,
        imageBase64: hasCdp && !questionHint ? null : cap?.imageBase64 || null,
        parentSignal: streamAbort.signal,
      }).then((p) => {
        if (!aborted) sseWrite(res, 'plan', { step, model: p.model, ms: p.ms, ok: Boolean(p.parsed), thought: p.parsed?.thought || '', error: p.error });
        return p;
      });

      const [eyes, gate, plan] = await Promise.all([eyesPromise, gatePromise, planPromise]);
      if (aborted) break;

      if (gate.ok && gate.state === 'popup_login' && policy !== 'act' && !questionHint) {
        finish({ reason: 'blocked', message: 'Login or payment prompt detected — handing control back to you.' });
        break;
      }

      if (gate.ok && gate.donePct >= 92 && step > 1) {
        try { appendTurn('assistant', `[Tandem Done] Clef verified ${gate.donePct}% complete.`); } catch { /* ignore */ }
        finish({
          reason: 'completed',
          message: eyes.text || `Done — verified ${gate.donePct}% complete.`,
          totalMs: Date.now() - stepT0,
        });
        break;
      }

      let chosenPlan = plan;
      if (!chosenPlan.parsed && cap?.imageBase64 && chosenPlan.model !== 'gemma4') {
        chosenPlan = await callModelPlan({
          apiKey,
          model: 'gemma4',
          systemPrompt,
          userPrompt,
          imageBase64: cap.imageBase64,
          parentSignal: streamAbort.signal,
        });
        if (!aborted) {
          sseWrite(res, 'plan', {
            step,
            model: chosenPlan.model,
            ms: chosenPlan.ms,
            ok: Boolean(chosenPlan.parsed),
            thought: chosenPlan.parsed?.thought || '',
            fallback: true,
          });
        }
      }

      if (aborted) break;
      const parsed = chosenPlan.parsed;
      if (!parsed) {
        // If user asked a question and model answered in plain text, surface it!
        if (questionHint && chosenPlan.raw && chosenPlan.raw.trim().length > 8) {
          const cleanAnswer = chosenPlan.raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 700);
          sseWrite(res, 'answer', { text: cleanAnswer, model: chosenPlan.model, safetyState: gate.state || 'clear' });
          finish({ reason: 'answered', message: cleanAnswer.slice(0, 140), totalMs: Date.now() - stepT0 });
          break;
        }
        finish({ reason: 'plan_failed', message: eyes.text || chosenPlan.error || 'Could not produce a safe plan.' });
        break;
      }

      // Emit mission checklist once on step 1 when planner decomposes a multi-step goal
      if (step === 1 && Array.isArray(parsed.subgoals) && parsed.subgoals.length >= 2) {
        missionSteps = parsed.subgoals.slice(0, 5).map((s) => String(s).trim()).filter(Boolean);
        sseWrite(res, 'mission', { steps: missionSteps, activeIndex: 0 });
      } else if (missionSteps.length > 0) {
        sseWrite(res, 'mission', { steps: missionSteps, activeIndex: Math.min(step - 1, missionSteps.length - 1) });
      }

      // If fast model requested deeper spatial reasoning, seamlessly escalate to qwen38-27b once!
      if (parsed.need_deep && !deepEscalated && !stuckEscalated && cap?.imageBase64) {
        deepEscalated = true;
        sseWrite(res, 'escalate', { step, nextModel: 'qwen38-27b', reason: 'need_deep' });
        continue;
      }

      // Direct Hyperintelligent Answer path (never moves mouse!)
      const rawActions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 4) : [];
      if (parsed.intent === 'answer' || (questionHint && rawActions.length === 0)) {
        const answerText = String(parsed.answer || parsed.spoken || parsed.thought || eyes.text || 'Done.').trim();
        sseWrite(res, 'answer', {
          text: answerText,
          model: chosenPlan.model,
          safetyState: gate.ok ? gate.state : 'clear',
        });
        try { appendTurn('assistant', `[Answer] ${answerText.slice(0, 180)}`); } catch { /* ignore */ }
        finish({ reason: 'answered', message: parsed.spoken || answerText.slice(0, 120), totalMs: Date.now() - stepT0 });
        break;
      }

      if (parsed.done && rawActions.length === 0) {
        if (missionSteps.length > 0) sseWrite(res, 'mission', { steps: missionSteps, activeIndex: missionSteps.length });
        try { appendTurn('assistant', `[Tandem Done] ${parsed.thought || 'Completed'}`); } catch { /* ignore */ }
        finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
        break;
      }

      // Sanitize, validate coordinates/URLs, deduplicate, and enforce policy
      const safeActions = [];
      const droppedReasons = [];

      for (const rawAct of rawActions) {
        const sanitized = sanitizeAction(rawAct, { hasCdp, activeWindowTitle: preTitle });
        if (!sanitized.ok) {
          droppedReasons.push(sanitized.reason);
          continue;
        }
        const act = sanitized.action;
        // Always pause before irreversible payment / checkout / account-deletion clicks, even in Act mode!
        if ((act.action === 'click_text' || act.action === 'cdp_click') && isHighImpactLabel(act.label || act.selector)) {
          finish({
            reason: 'needs_approval',
            message: `Paused before high-impact action "${act.label || act.selector}" — please confirm and click it yourself.`,
          });
          return;
        }
        if (policy === 'ask' && isDangerousAction(act)) {
          finish({
            reason: 'needs_approval',
            message: `Paused before risky action: ${describeAction(act)}`,
          });
          return;
        }
        const sig = actionSig(act);
        if (executedSigs.has(sig) || (_recentNoOpSigs.has(sig) && Date.now() - _recentNoOpSigs.get(sig) < 15000)) {
          droppedReasons.push('duplicate');
          continue;
        }
        safeActions.push(act);
      }

      if (safeActions.length === 0) {
        const why = droppedReasons.includes('blocked_security')
          ? 'Blocked a shell or credential-revealing action for your security.'
          : droppedReasons.includes('blocked_self_window')
            ? 'Switch out of the kili window first so I do not click my own controls.'
            : droppedReasons.includes('duplicate')
              ? 'Stopped to avoid repeating the same action.'
              : parsed.answer || parsed.thought || 'No safe action needed.';
        finish({ reason: droppedReasons.includes('blocked_security') ? 'security_blocked' : 'no_safe_action', message: why });
        break;
      }

      // Push invisible-to-capture overlay cursor when GUI clicking
      const firstCoord = safeActions.find((a) => COORD_ACTIONS.has(a.action));
      if (firstCoord) {
        pushDesktopOverlay({
          cursor: { x: firstCoord.x, y: firstCoord.y, label: String(parsed.cursor?.label || '').slice(0, 28) },
          overlays: [{ type: 'ripple', x: firstCoord.x, y: firstCoord.y, color: '#157a41', label: String(parsed.cursor?.label || '').slice(0, 28) }],
          statusText: String(parsed.spoken || parsed.thought || 'Tandem').slice(0, 60),
          active: true,
          ttlSeconds: 4,
        });
      }

      // In Guide mode, still allow safe non-input tools (answer/remember), block OS clicks
      if (policy === 'guide' && safeActions.some((a) => !['remember'].includes(a.action))) {
        finish({ reason: 'guided', message: parsed.spoken || parsed.thought || 'Highlighted target (Guide mode).' });
        break;
      }

      // Execute batched actions
      const execT0 = Date.now();
      const execResults = [];
      let openedSomething = false;
      let needsScreenVerify = false;
      let createdArtifact = false;

      for (const act of safeActions) {
        if (aborted) break;
        const sig = actionSig(act);
        executedSigs.add(sig);
        if (['click', 'double_click', 'right_click', 'type', 'hotkey'].includes(act.action)) {
          // Wait for newly launched window to claim foreground focus before typing!
          if (act.action === 'type' && openedSomething) {
            await new Promise((r) => setTimeout(r, 1100));
            if (aborted) break;
          }
          didExecuteInput = true;
          needsScreenVerify = true;
        }
        if (['open_app', 'focus_window', 'open_url', 'cdp_navigate', 'search_web', 'draft_email', 'open_ide'].includes(act.action)) {
          openedSomething = true;
          needsScreenVerify = true;
        }
        if (act.action === 'write_file' || act.action === 'remember' || act.action === 'draw_in_paint') {
          createdArtifact = true;
        }
        const nextAct = safeActions[safeActions.indexOf(act) + 1];
        const nextHint = nextAct ? actionSig(nextAct) : (missionSteps[Math.min(step, missionSteps.length - 1)] || '');
        const announce = (info) => {
          sseWrite(res, 'cursor_plan', { step, ...info, next: String(nextHint).slice(0, 48) });
          pushDesktopOverlay({
            cursor: { x: info.x, y: info.y, label: `${info.label}${nextHint ? ` → ${String(nextHint).slice(0, 18)}` : ''}`.slice(0, 40) },
            overlays: [{ type: 'ripple', x: info.x, y: info.y, color: '#157a41', label: String(info.label || '').slice(0, 28) }],
            statusText: String(parsed.spoken || `${info.action} ${info.label}`).slice(0, 64),
            active: true,
            ttlSeconds: 3,
          });
        };
        if (COORD_ACTIONS.has(act.action)) {
          announce({ action: act.action, label: String(parsed.cursor?.label || act.action), x: act.x, y: act.y });
          await new Promise((r) => setTimeout(r, 180));
        }
        const { result: r, artifact } = await execAction(act, {
          announce,
          addNote: (txt) => {
            const clean = String(txt).slice(0, 900);
            stitchNotes.push(clean);
            if (stitchNotes.length > 6) stitchNotes.shift();
            pushSharedStitchNote(clean);
          },
        }).catch((e) => ({
          result: { ok: false, error: e instanceof Error ? e.message : 'exec error' },
          artifact: null,
        }));
        const execLabel = describeExecAction(act);
        const item = { action: execLabel, ok: Boolean(r?.ok), detail: String(r?.text || r?.summary || r?.url || r?.error || '').slice(0, 70) };
        execResults.push(item);
        sseWrite(res, 'exec', { step, ...item });
        if (artifact) sseWrite(res, 'artifact', artifact);
        if (!r?.ok) break;
      }
      const execMs = Date.now() - execT0;
      if (aborted) break;

      const hadErr = execResults.some((x) => !x.ok);
      // Reading/saving notes never changes screen pixels — NEVER trigger false no-Δ escalation!
      const isReadOnlyBatch = safeActions.every((a) => a.action === 'read_screen' || a.action === 'save_note' || a.action === 'wait');
      if (isReadOnlyBatch && !hadErr) {
        const note = `${chosenPlan.model}: ${execResults.map((x) => `${x.action}=ok`).join(', ')}`;
        stepNotes.push(note);
        sseWrite(res, 'verify', { step, changed: true, execMs, totalStepMs: Date.now() - stepT0 });
        stuckEscalated = false;
        continue;
      }

      // Instant completion for pure create/draft/search/memory commands when all tools succeeded!
      const isCreateBatch =
        !hadErr &&
        (createdArtifact || safeActions.every((a) => ['write_file', 'draft_email', 'search_web', 'remember', 'open_ide'].includes(a.action))) &&
        (parsed.done || parsed.intent === 'create' || safeActions.length >= 1);

      if (isCreateBatch && !needsScreenVerify) {
        if (missionSteps.length > 0) sseWrite(res, 'mission', { steps: missionSteps, activeIndex: missionSteps.length });
        try { appendTurn('assistant', `[Created] ${execResults.map((x) => x.action).join(', ')}`); } catch { /* ignore */ }
        finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
        break;
      }

      if (isCreateBatch && parsed.done) {
        if (missionSteps.length > 0) sseWrite(res, 'mission', { steps: missionSteps, activeIndex: missionSteps.length });
        try { appendTurn('assistant', `[Done] ${parsed.spoken || parsed.thought || 'Completed'}`); } catch { /* ignore */ }
        finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
        break;
      }

      // Smart settle wait: Office/desktop apps need ~1.5s to render their window cleanly
      const appLaunch = safeActions.some((a) => a.action === 'open_app');
      await new Promise((r) => setTimeout(r, appLaunch ? 1500 : openedSomething ? 900 : 300));
      if (aborted) break;

      const [postCap, postCdp] = await Promise.all([
        captureDesktop({ maxWidth: 640, quality: 50 }).catch(() => ({ ok: false })),
        hasCdp ? getCdpDomMap(1).catch(() => ({ ok: false, url: '' })) : Promise.resolve({ ok: false, url: '' }),
      ]);
      const postTitle = postCap?.windowTitle || '';
      const dhashDiff = preDhash && postCap?.dHash ? hexHamming(preDhash, postCap.dHash) : null;
      const thumbDiffPct = computeThumbDiffPct(preThumbRgb, postCap?.thumbRgbB64);
      const titleChanged = Boolean(preTitle && postTitle && preTitle !== postTitle);
      const urlChanged = Boolean(hasCdp && preCdpUrl && postCdp.url && postCdp.url !== preCdpUrl);
      const fallbackChanged = !dhashDiff && thumbDiffPct === null && preFallbackHash && postCap?.imageBase64 ? preFallbackHash !== fallbackHash(postCap.imageBase64) : false;
      const screenChanged = Boolean(
        titleChanged ||
        urlChanged ||
        (thumbDiffPct !== null && thumbDiffPct >= 1.2) ||
        (dhashDiff !== null ? dhashDiff >= 3 : fallbackChanged || !postCap?.ok),
      );

      // Remember dead/no-op actions across turns so follow-up commands never hammer the same dead spot!
      if (!screenChanged && safeActions.length > 0) {
        for (const a of safeActions) recordNoOpSig(actionSig(a));
      }

      sseWrite(res, 'verify', {
        step,
        changed: screenChanged,
        dhashBits: dhashDiff ?? undefined,
        diffPct: thumbDiffPct ?? undefined,
        titleChanged,
        urlChanged,
        execMs,
        totalStepMs: Date.now() - stepT0,
      });

      const note = `${chosenPlan.model}: ${execResults.map((x) => `${x.action}=${x.ok ? 'ok' : 'err'}`).join(', ')} (changed=${screenChanged}, bits=${dhashDiff ?? '?'}, diff=${thumbDiffPct ?? '?'}%)`;
      stepNotes.push(note);
      try {
        appendTurn('assistant', `[Tandem S${step}] ${String(parsed.thought || '').slice(0, 110)} -> ${note}`);
        recordAudit({
          tool: 'tandem',
          action: chosenPlan.model,
          detail: `${goal.slice(0, 48)} -> ${note} [${Date.now() - stepT0}ms]`,
          risk: 'safe',
          ok: !hadErr,
          durationMs: Date.now() - stepT0,
        });
      } catch {
        // non-fatal
      }

      // Single-step done cleanly after successful open/search/draft/window close when no follow-up remains
      const closedAndGone =
        !hadErr &&
        screenChanged &&
        safeActions.length === 1 &&
        safeActions[0].action === 'window_action' &&
        safeActions[0].op === 'close' &&
        !/\b(and|then|after|open|click|switch|create|make|type)\b/i.test(goal);

      if ((parsed.done || closedAndGone) && !hadErr) {
        if (missionSteps.length > 0) sseWrite(res, 'mission', { steps: missionSteps, activeIndex: missionSteps.length });
        finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
        break;
      }

      // Self-critique escalation to DeepSeek interactive on miss/stall
      if ((!screenChanged || hadErr) && !stuckEscalated) {
        stuckEscalated = true;
        sseWrite(res, 'escalate', {
          step,
          nextModel: 'deepseekv4.1-flash-1017-interactive',
          reason: hadErr ? 'action_error' : 'no_screen_change',
        });
      } else if ((!screenChanged || hadErr) && stuckEscalated) {
        finish({
          reason: 'stuck',
          message: 'Screen did not respond after self-critique recovery — handing control back to you.',
        });
        break;
      } else {
        stuckEscalated = false;
      }
    }

    if (!aborted && !res.writableEnded) {
      if (missionSteps.length > 0) sseWrite(res, 'mission', { steps: missionSteps, activeIndex: missionSteps.length });
      finish({ reason: 'max_steps', message: 'Finished task steps.' });
    }
  } finally {
    clearInterval(keepalive);
    res.removeListener('close', onDisconnect);
    if (process.platform === 'win32') {
      try { clearDesktopOverlay(); } catch { /* ignore */ }
      if (aborted && didExecuteInput) {
        try { await runDesktopAction({ action: 'release_all' }); } catch { /* ignore */ }
      }
    }
    if (!res.writableEnded) {
      try { res.end(); } catch { /* ignore */ }
    }
  }
}
