/**
 * kili · TANDEM — Fool-Proof Speculative Parallel Streaming Computer-Use Engine
 * (server/tandemEngine.mjs)
 *
 * Orchestrates 5 live-benchmarked Sarvam models IN TANDEM over ONE persistent SSE stream:
 *   t ~45ms  : BitBlt frame (with resolution-independent dHash) + Win32 UI tree + Chrome CDP DOM map
 *   t ~500ms : gemma4 instant 1-line scene narration (zero dead air!)
 *   t ~500ms : clef 27B calibrated safety/dialog/progress gate
 *   t ~1.2s  : qwen38-27b GUI grounding + batched 1-4 macro plan (or glm5.3-flash on CDP DOM)
 *   Exec     : Validated, clamped, loop-guarded batch -> smart settle wait -> dHash/title/URL verify
 *   On miss  : Escalates ONCE to deepseekv4.1-flash-1017-interactive (deep multimodal re-plan!)
 *
 * Hardening guarantees:
 *   - AbortController wired from client Stop/disconnect into EVERY in-flight Sarvam call
 *   - Hard per-lane timeouts + 1 transient retry on 429/502/503/timeout for planners
 *   - Resolution- & quality-independent perceptual dHash + window title + CDP URL diffing
 *   - Strict URL scheme guard, coordinate range validation, kili self-click protection
 *   - Explicit Ask-mode pause (never silent skip) + automatic cleanup (overlay clear + release_all)
 *   - Single guaranteed `done` event + SSE keepalive heartbeat + honest cloud-mode guard
 */
import crypto from 'node:crypto';
import { executeOpenApp, executeOpenUrl } from './agentActions.mjs';
import { getCdpDomMap, runCdpAction } from './cdpDriver.mjs';
import {
  captureDesktop,
  clearDesktopOverlay,
  getUiTree,
  pushDesktopOverlay,
  runDesktopAction,
} from './desktopDriver.mjs';
import { appendTurn, getMemoryContext } from './memoryStore.mjs';
import { recordAudit } from './safetyNet.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';
const ALLOWED_ACTIONS = new Set([
  'cdp_click',
  'cdp_type',
  'cdp_navigate',
  'click',
  'double_click',
  'right_click',
  'move',
  'type',
  'hotkey',
  'scroll',
  'open_app',
  'open_url',
  'wait',
]);
const COORD_ACTIONS = new Set(['click', 'double_click', 'right_click', 'move']);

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
  const t = String(title || '').toLowerCase();
  return /\bkili\b.*(open skydive|desktop|business|pulse)|localhost:4173|127\.0\.0\.1:4173|localhost:5173/.test(t);
}

function isDangerousAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') {
    const keys = Array.isArray(act.keys) ? act.keys.join('+').toLowerCase() : String(act.keys || '').toLowerCase();
    if (/alt\+f4|win\+r|win\+l|ctrl\+alt\+del|ctrl\+shift\+esc|ctrl\+w/.test(keys)) return true;
  }
  if (a === 'type' && act.pressEnter && /\b(delete|drop table|rm -rf|format |shutdown|pay|confirm order|send money)\b/i.test(String(act.text || ''))) {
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
  if (!ALLOWED_ACTIONS.has(action)) return { ok: false, reason: `unsupported:${action}` };

  if (COORD_ACTIONS.has(action)) {
    if (isKiliWindow(activeWindowTitle)) return { ok: false, reason: 'blocked_self_window' };
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 2 || x > 998 || y < 2 || y > 998) {
      return { ok: false, reason: 'invalid_coords' };
    }
    return {
      ok: true,
      action: { action, x: Math.round(x), y: Math.round(y) },
    };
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
        : { action, amount },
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
            instructions: 'Is there a blocker on screen?',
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

async function callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, attempt = 1 }) {
  const t0 = Date.now();
  const useImg = Boolean(imageBase64) && model !== 'glm5.3-flash' && model !== 'glm5.3';
  const timeoutMs = model.includes('deepseek') ? 22000 : 14000;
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
        temperature: 0.1,
        max_tokens: model.includes('deepseek') ? 1800 : 1000,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && attempt === 1 && !parentSignal?.aborted && (res.status === 429 || res.status === 502 || res.status === 503)) {
      cleanup();
      await new Promise((r) => setTimeout(r, 350 + Math.floor(Math.random() * 250)));
      if (parentSignal?.aborted) return { ok: false, model, ms: Date.now() - t0, parsed: null, error: 'aborted' };
      return callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, attempt: 2 });
    }
    return {
      ok: res.ok,
      model,
      ms: Date.now() - t0,
      parsed: parseJson(data?.choices?.[0]?.message?.content || ''),
      error: data?.error?.message || (!res.ok ? `HTTP ${res.status}` : undefined),
    };
  } catch (err) {
    const isAbort = parentSignal?.aborted;
    if (!isAbort && attempt === 1) {
      cleanup();
      await new Promise((r) => setTimeout(r, 250));
      if (!parentSignal?.aborted) {
        return callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64, parentSignal, attempt: 2 });
      }
    }
    return {
      ok: false,
      model,
      ms: Date.now() - t0,
      parsed: null,
      error: isAbort ? 'aborted' : err instanceof Error ? err.message : 'net error',
    };
  } finally {
    cleanup();
  }
}

async function execAction(act) {
  const t = String(act?.action || '').toLowerCase();
  if (t === 'cdp_click' || t === 'cdp_type' || t === 'cdp_navigate') return runCdpAction(act);
  if (t === 'open_app') return executeOpenApp(String(act.app || act.target || ''));
  if (t === 'open_url') return executeOpenUrl(String(act.url || ''), act.browser || 'chrome');
  if (['click', 'double_click', 'right_click', 'move', 'type', 'hotkey', 'scroll', 'wait'].includes(t)) {
    return runDesktopAction({ ...act, action: t });
  }
  return { ok: false, error: `Unsupported action: ${t}` };
}

function actionSig(act) {
  const a = String(act?.action || '').toLowerCase();
  if (COORD_ACTIONS.has(a)) {
    // Bucket within 12px so tiny model jitter doesn't defeat loop protection
    return `${a}(${Math.round(Number(act.x) / 12) * 12},${Math.round(Number(act.y) / 12) * 12})`;
  }
  if (a === 'open_app') return `open_app:${String(act.app || '').toLowerCase()}`;
  if (a === 'open_url' || a === 'cdp_navigate') return `${a}:${String(act.url || '').toLowerCase()}`;
  if (a === 'cdp_click') return `cdp_click:${String(act.selector || act.label || '').toLowerCase()}`;
  if (a === 'cdp_type') return `cdp_type:${String(act.selector || act.label || '').toLowerCase()}:${String(act.text || '').slice(0, 24)}`;
  return `${a}:${String(act.text || (Array.isArray(act.keys) ? act.keys.join('+') : act.keys) || '').slice(0, 24)}`;
}

function describeAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') return `hotkey ${(Array.isArray(act.keys) ? act.keys.join('+') : act.keys)}`;
  if (a === 'open_url' || a === 'cdp_navigate') return `${a} ${String(act.url || '').slice(0, 50)}`;
  if (a === 'type') return `type "${String(act.text || '').slice(0, 30)}"${act.pressEnter ? '+Enter' : ''}`;
  return actionSig(act);
}

/**
 * Persistent SSE Tandem Execution Loop — runs multiple parallel-orchestrated steps
 * inside ONE open HTTP stream with live millisecond telemetry per model lane.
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
    // Honest cloud guard: Vercel Linux has no desktop or local Chrome CDP
    if (process.platform !== 'win32') {
      finish({
        reason: 'cloud_only',
        message: 'Live desktop control requires running kili locally on Windows (`npm start`). Cloud Business/Pulse/Records work right here!',
      });
      return;
    }

    const goal = String(body.goal || '').trim().slice(0, 600);
    const policy = ['guide', 'ask', 'act'].includes(body.policy) ? body.policy : 'act';
    const maxSteps = Math.max(1, Math.min(8, Number(body.maxSteps) || 5));

    if (!goal) {
      finish({ reason: 'empty_goal', message: 'Enter a clear task first.' });
      return;
    }

    // Filler filter so stray "Okay." never triggers desktop actions
    const norm = goal.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (/^(ok|okay|yeah|yep|yup|no|nope|um|uh|hmm|hm|wait|stop|cool|nice|alright|sure|thanks|thank you)$/.test(norm)) {
      finish({ reason: 'filler', message: 'Listening — give me a specific task.' });
      return;
    }

    let memory = { recentTurns: [], facts: [] };
    try {
      memory = getMemoryContext();
      appendTurn('user', `[Tandem] ${goal}`);
    } catch {
      // non-fatal
    }

    const executedSigs = new Set();
    const stepNotes = [];
    let stuckEscalated = false;

    const systemPrompt = [
      'You are kili TANDEM — a surgical, zero-fluff Windows desktop agent.',
      'RULES:',
      '1. If CHROME CDP ELEMENTS are listed, ALWAYS use cdp_click / cdp_type / cdp_navigate with those exact selectors/labels.',
      '2. To open websites or desktop apps, ALWAYS use open_url or open_app (NEVER click taskbar icons).',
      '3. For visible GUI targets on screenshots, output EXACT normalized coordinates (2..998). Omit x/y if unsure — never guess the center.',
      '4. NEVER target kili itself (localhost:4173 / 127.0.0.1:4173). NEVER repeat an action listed in ALREADY TRIED.',
      '5. If the user only asked to describe/check/inspect, set done:true and actions:[].',
      '6. Batch 1-4 crisp sequential steps. If blocked by login/captcha/payment, set done:true and actions:[].',
      'Return ONLY raw JSON:',
      '{"thought":"short factual line","spoken":"5-10 word update","done":false,"risk":"safe|confirm","cursor":{"label":"target"},"actions":[{"action":"cdp_click|cdp_type|cdp_navigate|click|double_click|right_click|type|hotkey|scroll|open_app|open_url|wait","selector":"","label":"","text":"","url":"","app":"","browser":"chrome","pressEnter":false,"keys":[],"ms":300}]}',
    ].join('\n');

    for (let step = 1; step <= maxSteps && !aborted; step++) {
      const stepT0 = Date.now();
      sseWrite(res, 'step_start', { step, maxSteps });

      // LANE 1: Parallel fast sensing (BitBlt + Win32 UI tree + Chrome CDP DOM)
      const senseT0 = Date.now();
      const [cdpDom, uiTree, cap] = await Promise.all([
        getCdpDomMap(30).catch(() => ({ ok: false, elements: [], url: '', title: '', ms: 0 })),
        getUiTree(28).catch(() => ({ ok: false, title: '', controls: [], ms: 0 })),
        captureDesktop({ maxWidth: 1280, quality: 66 }).catch(() => ({ ok: false })),
      ]);
      if (aborted) break;

      const preDhash = cap?.dHash || '';
      const preFallbackHash = fallbackHash(cap?.imageBase64);
      const preTitle = uiTree.title || cap?.windowTitle || '';
      const preCdpUrl = cdpDom.url || '';
      const hasCdp = Boolean(cdpDom.ok && cdpDom.elements.length >= 4);

      sseWrite(res, 'sense', {
        step,
        ms: Date.now() - senseT0,
        cdp: hasCdp,
        windowTitle: preTitle,
        controls: uiTree.controls?.length || 0,
        elements: cdpDom.elements?.length || 0,
      });

      if (!cap?.ok && !hasCdp) {
        finish({ reason: 'capture_failed', message: 'Screen capture unavailable and Debug Chrome is not connected.' });
        return;
      }

      const memTurns = (memory.recentTurns || []).slice(-6).map((t) => `${t.role === 'user' ? 'User' : 'kili'}: ${String(t.text || '').slice(0, 110)}`);
      const userPrompt = [
        `GOAL: ${goal}`,
        `POLICY: ${policy}`,
        memory.facts?.length ? `PREFERENCES: ${memory.facts.slice(-5).join('; ')}` : '',
        memTurns.length ? `MEMORY:\n${memTurns.join('\n')}` : '',
        stepNotes.length ? `ALREADY TRIED:\n${stepNotes.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : '',
        `ACTIVE WINDOW: "${preTitle || 'unknown'}"`,
        hasCdp ? `CHROME CDP (${preCdpUrl}):\n${JSON.stringify(cdpDom.elements.slice(0, 26))}` : 'CHROME CDP: not connected.',
        uiTree.ok && uiTree.controls.length ? `WIN32 CONTROLS:\n${JSON.stringify(uiTree.controls.slice(0, 20))}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      // LANES 2, 3, 4: TRUE SPECULATIVE PARALLEL INFERENCE!
      const primaryModel = stuckEscalated ? 'deepseekv4.1-flash-1017-interactive' : hasCdp ? 'glm5.3-flash' : 'qwen38-27b';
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
        imageBase64: hasCdp ? null : cap?.imageBase64 || null,
        parentSignal: streamAbort.signal,
      }).then((p) => {
        if (!aborted) sseWrite(res, 'plan', { step, model: p.model, ms: p.ms, ok: Boolean(p.parsed), thought: p.parsed?.thought || '', error: p.error });
        return p;
      });

      const [eyes, gate, plan] = await Promise.all([eyesPromise, gatePromise, planPromise]);
      if (aborted) break;

      // Early honest stop if Clef gate sees login/payment popup or goal already done!
      if (gate.ok && gate.state === 'popup_login' && policy !== 'act') {
        finish({ reason: 'blocked', message: 'Login/payment popup detected — handing control to you.' });
        break;
      }

      if (gate.ok && gate.donePct >= 92 && step > 1) {
        try { appendTurn('assistant', `[Tandem Done] Clef verified ${gate.donePct}% complete.`); } catch { /* ignore */ }
        finish({
          reason: 'completed',
          message: eyes.text || `Done — Clef verified ${gate.donePct}% complete.`,
          totalMs: Date.now() - stepT0,
        });
        break;
      }

      let chosenPlan = plan;
      // Fast fallback to gemma4 if qwen/deepseek/glm failed or returned malformed JSON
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
        finish({ reason: 'plan_failed', message: eyes.text || chosenPlan.error || 'Could not produce a safe action plan.' });
        break;
      }

      if (parsed.done) {
        try { appendTurn('assistant', `[Tandem Done] ${parsed.thought || 'Completed'}`); } catch { /* ignore */ }
        finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
        break;
      }

      // Sanitize, validate coordinates/URLs, deduplicate, and enforce policy
      const rawActions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 4) : [];
      const safeActions = [];
      const droppedReasons = [];

      for (const rawAct of rawActions) {
        const sanitized = sanitizeAction(rawAct, { hasCdp, activeWindowTitle: preTitle });
        if (!sanitized.ok) {
          droppedReasons.push(sanitized.reason);
          continue;
        }
        const act = sanitized.action;
        if (policy === 'ask' && isDangerousAction(act)) {
          finish({
            reason: 'needs_approval',
            message: `Paused in Ask mode before risky action: ${describeAction(act)}`,
          });
          return;
        }
        const sig = actionSig(act);
        if (executedSigs.has(sig)) {
          droppedReasons.push('duplicate');
          continue;
        }
        safeActions.push(act);
      }

      if (safeActions.length === 0) {
        const why = droppedReasons.includes('blocked_self_window')
          ? 'Switch out of the kili window first so I do not click my own controls.'
          : droppedReasons.includes('duplicate')
            ? 'Stopped to avoid repeating the same action.'
            : parsed.thought || 'No safe action available for this screen.';
        finish({ reason: 'no_safe_action', message: why });
        break;
      }

      // Push invisible-to-capture overlay cursor
      const firstCoord = safeActions.find((a) => COORD_ACTIONS.has(a.action));
      if (firstCoord || (parsed.cursor && Number.isFinite(Number(parsed.cursor.x)) && Number.isFinite(Number(parsed.cursor.y)))) {
        const cx = firstCoord ? firstCoord.x : Math.max(10, Math.min(990, Number(parsed.cursor.x)));
        const cy = firstCoord ? firstCoord.y : Math.max(10, Math.min(990, Number(parsed.cursor.y)));
        pushDesktopOverlay({
          cursor: { x: cx, y: cy, label: String(parsed.cursor?.label || '').slice(0, 28) },
          overlays: [{ type: 'ripple', x: cx, y: cy, color: '#157a41', label: String(parsed.cursor?.label || '').slice(0, 28) }],
          statusText: String(parsed.spoken || parsed.thought || 'Tandem').slice(0, 60),
          active: true,
          ttlSeconds: 4,
        });
      }

      if (policy === 'guide') {
        finish({ reason: 'guided', message: parsed.spoken || parsed.thought || 'Highlighted target.' });
        break;
      }

      // Execute batched actions
      const execT0 = Date.now();
      const execResults = [];
      let openedSomething = false;
      for (const act of safeActions) {
        if (aborted) break;
        const sig = actionSig(act);
        executedSigs.add(sig);
        if (['click', 'double_click', 'right_click', 'type', 'hotkey'].includes(act.action)) {
          didExecuteInput = true;
        }
        if (act.action === 'open_app' || act.action === 'open_url' || act.action === 'cdp_navigate') {
          openedSomething = true;
        }
        const r = await execAction(act).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : 'exec error' }));
        const item = { action: sig, ok: Boolean(r?.ok), detail: String(r?.text || r?.summary || r?.url || r?.error || '').slice(0, 70) };
        execResults.push(item);
        sseWrite(res, 'exec', { step, ...item });
        if (!r?.ok) break;
      }
      const execMs = Date.now() - execT0;
      if (aborted) break;

      // Smart settle wait: launching an app/page takes longer than clicking a button
      await new Promise((r) => setTimeout(r, openedSomething ? 900 : 300));
      if (aborted) break;

      // Resolution-independent post-action verification: dHash Hamming distance + title + CDP URL!
      const [postCap, postCdp] = await Promise.all([
        captureDesktop({ maxWidth: 640, quality: 50 }).catch(() => ({ ok: false })),
        hasCdp ? getCdpDomMap(1).catch(() => ({ ok: false, url: '' })) : Promise.resolve({ ok: false, url: '' }),
      ]);
      const postTitle = postCap?.windowTitle || '';
      const dhashDiff = preDhash && postCap?.dHash ? hexHamming(preDhash, postCap.dHash) : null;
      const titleChanged = Boolean(preTitle && postTitle && preTitle !== postTitle);
      const urlChanged = Boolean(hasCdp && preCdpUrl && postCdp.url && postCdp.url !== preCdpUrl);
      const fallbackChanged = !dhashDiff && preFallbackHash && postCap?.imageBase64 ? preFallbackHash !== fallbackHash(postCap.imageBase64) : false;
      const screenChanged = Boolean(
        titleChanged ||
        urlChanged ||
        (dhashDiff !== null ? dhashDiff >= 2 : fallbackChanged || !postCap?.ok),
      );

      sseWrite(res, 'verify', {
        step,
        changed: screenChanged,
        dhashBits: dhashDiff ?? undefined,
        titleChanged,
        urlChanged,
        execMs,
        totalStepMs: Date.now() - stepT0,
      });

      const note = `${chosenPlan.model}: ${execResults.map((x) => `${x.action}=${x.ok ? 'ok' : 'err'}`).join(', ')} (changed=${screenChanged}, bits=${dhashDiff ?? '?'})`;
      stepNotes.push(note);
      try {
        appendTurn('assistant', `[Tandem S${step}] ${String(parsed.thought || '').slice(0, 110)} -> ${note}`);
        recordAudit({
          tool: 'tandem',
          action: chosenPlan.model,
          detail: `${goal.slice(0, 48)} -> ${note} [${Date.now() - stepT0}ms]`,
          risk: 'safe',
          ok: execResults.every((x) => x.ok),
          durationMs: Date.now() - stepT0,
        });
      } catch {
        // non-fatal
      }

      // Speculative escalation: if screen didn't change or action errored, escalate ONCE to deepseek-interactive!
      const hadErr = execResults.some((x) => !x.ok);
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
          message: 'Screen did not respond after DeepSeek escalation — handing control back to you.',
        });
        break;
      } else {
        stuckEscalated = false;
      }
    }

    if (!aborted && !res.writableEnded) {
      finish({ reason: 'max_steps', message: `Finished ${maxSteps} Tandem steps.` });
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
