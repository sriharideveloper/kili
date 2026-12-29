/**
 * kili · Skydive v2 — Hybrid OpenAI-Skydive-Level Computer-Use Engine (server/skydiveV2.mjs)
 *
 * Replaces slow blind pixel loops with a 3-tier hybrid architecture:
 *  1. Chrome CDP DOM map (~20ms, 100% exact button/input/account selectors)
 *  2. Win32 UIAutomation/EnumChildWindows tree (~15ms, exact native Windows controls)
 *  3. Fast BitBlt capture (~45ms) + WDA_EXCLUDEFROMCAPTURE invisible overlay (zero mirror loop!)
 *
 * Single-call Batched Macro Planner (glm5.3-flash, ~380ms TTFB) emits 1-5 actions per turn
 * and verifies window/URL changes immediately after execution.
 */
import { executeDrawInPaint, executeOpenApp, executeOpenUrl, executeSearchWeb, executeWriteCode } from './agentActions.mjs';
import { getCdpDomMap, probeCdp, runCdpAction } from './cdpDriver.mjs';
import { captureDesktop, focusWindow, getUiTree, listWindows, pushDesktopOverlay, runDesktopAction, runScreenOcr, windowAction } from './desktopDriver.mjs';
import { appendTurn, getMemoryContext } from './memoryStore.mjs';
import { suggestAppsForGoal } from './osCatalog.mjs';
import { recordAudit } from './safetyNet.mjs';
import {
  checkCredentialPrompt,
  checkUnsafeAction,
  isKiliWindow,
  isLocalIpPrompt,
} from './secretGuard.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';
const _recentHybridGoals = new Map();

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

function isDangerousAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') {
    const keys = Array.isArray(act.keys) ? act.keys.join('+').toLowerCase() : String(act.keys || '').toLowerCase();
    if (/alt\+f4|win\+r|ctrl\+alt\+del|ctrl\+shift\+esc/.test(keys)) return true;
  }
  if (a === 'cdp_navigate' && /^javascript:|^file:/i.test(String(act.url || ''))) return true;
  return false;
}

async function callPlanner(apiKey, systemPrompt, userPrompt, imageBase64 = null, preferredModel = 'auto') {
  // DEFAULT TO ULTRA-FAST gemma4 (240-540ms, 0 thinking tokens!) so live voice feels conversational!
  // Only escalate to qwen38-27b / deepseek-interactive when explicitly requested or gemma4 fails to parse.
  const useVision = Boolean(imageBase64);
  let model = 'glm5.3-flash';
  if (useVision) {
    if (preferredModel === 'deep') model = 'deepseekv4.1-flash-1017-interactive';
    else if (preferredModel === 'precise') model = 'qwen38-27b';
    else model = 'gemma4';
  } else if (preferredModel === 'deep') {
    model = 'glm5.3';
  }
  const userContent = useVision
    ? [
        { type: 'text', text: userPrompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      ]
    : userPrompt;

  const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'api-subscription-key': apiKey,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: 0.15,
      max_tokens: model.includes('deepseek') ? 1600 : model === 'gemma4' ? 560 : 900,
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, model, raw: data?.choices?.[0]?.message?.content || '', error: data?.error?.message };
}

async function executeSingleAction(act) {
  const type = String(act?.action || '').toLowerCase();
  if (type === 'cdp_click' || type === 'cdp_type' || type === 'cdp_navigate') {
    return runCdpAction(act);
  }
  if (type === 'open_app') {
    return executeOpenApp(String(act.app || act.target || ''));
  }
  if (type === 'focus_window') {
    const r = await focusWindow(String(act.target || act.title || act.app || ''));
    return { ...r, summary: r.ok ? `Focused ${r.title}` : r.error };
  }
  if (type === 'window_action') {
    const r = await windowAction(String(act.target || act.title || ''), String(act.op || 'minimize'));
    return { ...r, summary: r.ok ? `${act.op}: ${r.title}` : r.error };
  }
  if (type === 'click_text') {
    const cap = await captureDesktop({ maxWidth: 1280, quality: 70, saveForOcr: true });
    if (!cap?.ok || !cap.ocrPath) return { ok: false, error: 'OCR capture failed' };
    const ocr = await runScreenOcr({ path: cap.ocrPath, sw: cap.screenWidth || 1920, sh: cap.screenHeight || 1080 });
    const q = String(act.label || act.text || '').toLowerCase().trim();
    const hit = (ocr?.elements || []).find((e) => String(e.t || '').toLowerCase().includes(q));
    if (!hit) return { ok: false, error: `Text "${q}" not found` };
    pushDesktopOverlay({
      cursor: { x: hit.x, y: hit.y, label: hit.t },
      overlays: [{ type: 'ripple', x: hit.x, y: hit.y, color: '#157a41', label: hit.t }],
      statusText: `Clicking ${hit.t}`,
      active: true,
      ttlSeconds: 3,
    });
    await new Promise((r) => setTimeout(r, 180));
    return runDesktopAction({ action: act.clickType || 'click', x: hit.x, y: hit.y });
  }
  if (type === 'open_url') {
    return executeOpenUrl(String(act.url || ''), act.browser || 'chrome');
  }
  if (type === 'search_web') {
    return executeSearchWeb(String(act.query || act.text || ''), act.browser || 'chrome');
  }
  if (type === 'draw_in_paint') {
    return executeDrawInPaint({
      filename: String(act.filename || 'kili_art.png'),
      pythonScript: String(act.pythonScript || act.script || ''),
      strokes: Array.isArray(act.strokes) ? act.strokes : null,
    });
  }
  if (type === 'write_file' || type === 'write_code' || type === 'create_file') {
    return executeWriteCode({
      filename: String(act.filename || 'kili_sheet.csv'),
      content: String(act.content || ''),
      openInBrowser: act.openInBrowser !== false,
    });
  }
  if (type === 'click' || type === 'double_click' || type === 'right_click' || type === 'move' || type === 'type' || type === 'hotkey' || type === 'scroll' || type === 'wait') {
    return runDesktopAction({ ...act, action: type });
  }
  return { ok: false, error: `Unsupported action: ${type}` };
}

export async function runHybridSkydiveStep({ apiKey, body }) {
  const started = Date.now();
  const goal = String(body.goal || '').trim().slice(0, 600);
  if (!goal) return { status: 400, payload: { error: 'Missing goal' } };

  // Ignore bare voice filler across English, Malayalam, Hindi & Manglish + dedup rapid spam
  const normGoal = goal.toLowerCase().replace(/[.,!?;:"'`~।]/g, '').replace(/\s+/g, ' ').trim();
  const isFiller = /^(ok|okay|yeah|yep|yup|no|nope|um|uh|hmm|hm|wait|stop|cool|nice|alright|sure|thanks|thank you|hello|hi|hey|i can|kutta|uppa|appuppa|apu pa|appa|amma|illa|illaa)$/.test(normGoal)
    || /^(അമ്മ|ഇല്ല|ഉപ്പ|അപ്പൂപ്പ|അപ്പൂപ്പാ|കുട്ടാ|ആ|ഹ|ഹലോ|അതെ|നന്ദി|ओके|हाँ|नहीं|अरे|अच्छा|ठीक|हैलो|अम्मा)$/.test(normGoal);
  const nowTs = Date.now();
  const prevTs = _recentHybridGoals.get(normGoal);
  const isDup = Boolean(prevTs && nowTs - prevTs < 4000);
  if (!isFiller && normGoal) _recentHybridGoals.set(normGoal, nowTs);
  if (isFiller || isDup) {
    return {
      status: 200,
      payload: {
        ok: true,
        thought: isDup ? 'Ignored duplicate voice trigger.' : 'Heard ambient filler — waiting for a clear command.',
        spoken: '',
        done: true,
        actions: [],
        execResults: [],
        telemetry: { perceptionMs: 0, planMs: 0, execMs: 0, totalMs: Date.now() - started, mode: 'idle', model: 'filter', batchSize: 0 },
      },
    };
  }

  // Hard privacy & security guard BEFORE any screenshot or LLM call!
  const credBlock = checkCredentialPrompt(goal);
  if (credBlock) {
    recordAudit({ tool: 'security_guard', action: 'credential_block', detail: goal.slice(0, 80), risk: 'blocked', ok: true, durationMs: Date.now() - started });
    return {
      status: 200,
      payload: {
        ok: true,
        thought: credBlock,
        spoken: 'For your security, I cannot look up or reveal passwords or keys.',
        done: true,
        actions: [],
        execResults: [],
        telemetry: { perceptionMs: 0, planMs: 0, execMs: 0, totalMs: Date.now() - started, mode: 'blocked', model: 'security-guard', batchSize: 0 },
      },
    };
  }
  if (isLocalIpPrompt(goal)) {
    const ipMsg = 'For security, I will not launch cmd/PowerShell or run ipconfig autonomously. Open Windows Settings → Network & internet → Properties to view your IP safely.';
    recordAudit({ tool: 'security_guard', action: 'ip_shell_block', detail: goal.slice(0, 80), risk: 'blocked', ok: true, durationMs: Date.now() - started });
    return {
      status: 200,
      payload: {
        ok: true,
        thought: ipMsg,
        spoken: 'Open Windows Settings, Network and internet, to check your IP safely.',
        done: true,
        actions: [],
        execResults: [],
        telemetry: { perceptionMs: 0, planMs: 0, execMs: 0, totalMs: Date.now() - started, mode: 'blocked', model: 'security-guard', batchSize: 0 },
      },
    };
  }

  const policy = ['guide', 'ask', 'act'].includes(body.policy) ? body.policy : 'act';
  const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
  const dryRun = Boolean(body.dryRun) || policy === 'guide';
  const memory = getMemoryContext();
  if (history.length === 0) appendTurn('user', `[Skydive] ${goal}`);

  // 1) Parallel ultra-fast perception: CDP DOM + Win32 UI tree + open windows + BitBlt capture
  const tPer = Date.now();
  const [cdpDom, uiTree, winRes, cap] = await Promise.all([
    getCdpDomMap(30).catch(() => ({ ok: false, elements: [], url: '', title: '', ms: 0 })),
    process.platform === 'win32' ? getUiTree(32).catch(() => ({ ok: false, title: '', controls: [], ms: 0 })) : Promise.resolve({ ok: false, title: '', controls: [], ms: 0 }),
    process.platform === 'win32' ? listWindows(12).catch(() => ({ ok: false, windows: [] })) : Promise.resolve({ ok: false, windows: [] }),
    process.platform === 'win32' ? captureDesktop({ maxWidth: 1280, quality: 68 }).catch(() => ({ ok: false })) : Promise.resolve({ ok: false }),
  ]);
  const perceptionMs = Date.now() - tPer;
  const openWins = Array.isArray(winRes?.windows) ? winRes.windows.map((w) => `${w.active ? '*' : ''}${w.title}`) : [];
  const appHints = suggestAppsForGoal(goal, 6);

  // Skip screenshot ONLY when real Chrome CDP DOM elements are live (100% exact web selectors).
  // For normal Chrome, Paint, VS Code, or desktop apps, ALWAYS attach the live BitBlt screenshot so it can actually SEE!
  const hasRichCdp = Boolean(cdpDom.ok && cdpDom.elements.length >= 4);
  const hasRichSemantic = hasRichCdp;
  const attachVision = !hasRichCdp && Boolean(cap?.ok && cap?.imageBase64);

  const systemPrompt = [
    'You are kili — a general-purpose Windows desktop & web AI agent.',
    'Navigate ANY open window, installed app, or web page using these universal primitives:',
    '- click_text: EXACT OCR click/double_click/right_click on ANY visible button, tab, or menu text on screen! Prefer over guessing raw pixels.',
    '- focus_window: Bring ANY already-open window from OPEN WINDOWS to the front before typing/clicking inside it.',
    '- window_action: minimize / maximize / restore / close any non-kili window.',
    '- open_app: Launch ANY installed app on the PC (auto-discovers Start Menu shortcuts). Raw shells (cmd/PowerShell) are blocked.',
    '- open_url / search_web: Navigate directly in Chrome or Google Search.',
    '- cdp_click / cdp_type / cdp_navigate: Exact DOM automation when CHROME CDP ELEMENTS are present.',
    '- click / double_click / right_click / type / hotkey / scroll / wait: General GUI interaction on visible targets (exact normalized coords 2..998).',
    '- write_file: Create real files (.html, .csv which opens in Excel, .md, .py).',
    '- draw_in_paint: Render artwork PNG via Pillow pythonScript (saving to OUT_PATH) and open in MS Paint.',
    'For jokes, banter, explanations, or questions in ANY language, reply directly and naturally in the SAME LANGUAGE inside "spoken" with done:true, actions:[].',
    'Set "need_deep":true if you need a stronger model for dense spatial reasoning.',
    'NEVER target kili itself (localhost:4173). After launching/creating/searching satisfies the request, set done:true immediately.',
    'Return ONLY raw JSON:',
    '{"need_deep":false,"thought":"1 short factual line","spoken":"Direct crisp voice reply in user language (state what you click & next)","done":false,"risk":"safe|confirm","cursor":null,"actions":[{"action":"click_text|focus_window|window_action|open_app|open_url|search_web|cdp_click|cdp_type|cdp_navigate|click|double_click|right_click|type|hotkey|scroll|write_file|draw_in_paint|wait","op":"","clickType":"click","target":"","app":"","url":"","query":"","selector":"","label":"","text":"","filename":"","content":"","pythonScript":"","browser":"chrome","pressEnter":false,"keys":[],"amount":-480,"ms":300}]}',
  ].join('\n');

  const memTurns = (memory.recentTurns || []).slice(-8).map((t) => `${t.role === 'user' ? 'User' : 'kili'}: ${String(t.text || '').slice(0, 140)}`);
  const userPrompt = [
    `GOAL: ${goal}`,
    memory.facts?.length ? `SAVED PREFERENCES:\n${memory.facts.slice(-6).join('; ')}` : '',
    memTurns.length ? `RECENT CONVERSATION MEMORY (do NOT forget earlier context!):\n${memTurns.join('\n')}` : '',
    history.length ? `THIS RUN'S PREVIOUS STEPS (do NOT repeat an identical action that already ran!):\n${history.map((h, i) => `${i + 1}. ${h}`).join('\n')}` : '',
    `ACTIVE WINDOW: "${uiTree.title || cap?.windowTitle || 'unknown'}"`,
    openWins.length ? `OPEN WINDOWS (* = active): ${openWins.join(' | ')}` : '',
    appHints.length ? `MATCHING INSTALLED APPS: ${appHints.join(', ')}` : '',
    cdpDom.ok
      ? `CHROME CDP PAGE: "${cdpDom.title}" (${cdpDom.url})\nELEMENTS:\n${JSON.stringify(cdpDom.elements.slice(0, 26))}`
      : 'CHROME CDP: not connected (use open_url / open_app / Win32 controls or vision).',
    uiTree.ok && uiTree.controls.length
      ? `WIN32 CONTROLS:\n${JSON.stringify(uiTree.controls.slice(0, 24))}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // 2) Plan batched macro actions (ultra-fast gemma4 default for real-time voice speed; escalates to qwen38-27b on parse miss!)
  const preferredModel = String(body.modelMode || 'auto');
  const tPlan = Date.now();
  let planned = await callPlanner(apiKey, systemPrompt, userPrompt, attachVision ? cap.imageBase64 : null, preferredModel);
  let parsed = parseJson(planned.raw);
  // Graceful upgrade to qwen38-27b if gemma4 returned malformed JSON OR signaled need_deep
  if ((!parsed || parsed.need_deep) && attachVision && planned.model !== 'qwen38-27b') {
    planned = await callPlanner(apiKey, systemPrompt, userPrompt, cap.imageBase64, 'precise');
    parsed = parseJson(planned.raw);
  }
  if (!parsed && attachVision) {
    planned = await callPlanner(apiKey, systemPrompt, userPrompt, null, 'auto');
    parsed = parseJson(planned.raw);
  }
  const planMs = Date.now() - tPlan;

  if (!parsed) {
    return {
      status: 200,
      payload: {
        ok: false,
        thought: 'Could not parse action plan.',
        spoken: 'Let me take another look.',
        done: false,
        actions: [],
        telemetry: { perceptionMs, planMs, execMs: 0, totalMs: Date.now() - started, mode: hasRichSemantic ? 'semantic' : 'vision', model: planned.model },
      },
    };
  }

  const actions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 5) : [];
  // Hard anti-gibberish + anti-loop safety check:
  // Refuse ungrounded pixel clicks AND refuse repeating the exact same action signature already executed in this run!
  const histText = history.join(' ').toLowerCase();
  const activeTitle = uiTree.title || cap?.windowTitle || '';
  const safeActions = actions.filter((act) => {
    if (checkUnsafeAction(act)) return false;
    const a = String(act?.action || '').toLowerCase();
    if (a === 'click' || a === 'double_click' || a === 'right_click' || a === 'type') {
      if (isKiliWindow(activeTitle)) return false;
    }
    if (a === 'click' || a === 'double_click' || a === 'right_click') {
      const hasX = Number.isFinite(Number(act.x)) && Number.isFinite(Number(act.y));
      if (!hasX) return false;
      if (!attachVision && (!uiTree.ok || uiTree.controls.length === 0)) return false;
      if (histText.includes(`${a}(${Math.round(Number(act.x))},${Math.round(Number(act.y))})`)) return false;
    }
    if ((a === 'open_url' && act.url && histText.includes(String(act.url).toLowerCase())) || (a === 'open_app' && act.app && histText.includes(`open_app:${String(act.app).toLowerCase()}`))) {
      return false;
    }
    return true;
  });
  const hasDanger = safeActions.some(isDangerousAction) || parsed.risk === 'confirm';
  const needsApproval = policy === 'ask' && safeActions.length > 0 && hasDanger;

  // Show live invisible-to-capture overlay cursor/box
  if (process.platform === 'win32' && parsed.cursor && Number.isFinite(Number(parsed.cursor.x))) {
    pushDesktopOverlay({
      cursor: parsed.cursor,
      overlays: [{ type: 'ripple', x: parsed.cursor.x, y: parsed.cursor.y, color: '#157a41', label: parsed.cursor.label || '' }],
      statusText: parsed.spoken || parsed.thought || 'Skydive',
      active: true,
      ttlSeconds: 4,
    });
  }

  // 3) Execute batched macro steps immediately when permitted
  const execResults = [];
  const tExec = Date.now();
  if (!dryRun && !needsApproval && !parsed.done && safeActions.length > 0) {
    let justOpened = false;
    for (const act of safeActions) {
      if (act.action === 'type' && justOpened) {
        await new Promise((r) => setTimeout(r, 1100));
      }
      const r = await executeSingleAction(act).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : 'exec error' }));
      if (act.action === 'open_app' || act.action === 'focus_window' || act.action === 'open_url' || act.action === 'search_web') {
        justOpened = true;
      }
      const sig = act.action === 'click' || act.action === 'double_click' || act.action === 'right_click'
        ? `${act.action}(${Math.round(Number(act.x))},${Math.round(Number(act.y))})`
        : act.action === 'open_app'
          ? `open_app:${act.app}`
          : act.action === 'open_url'
            ? `open_url:${act.url}`
            : act.action;
      execResults.push({ action: sig, ok: Boolean(r?.ok), detail: r?.text || r?.summary || r?.url || r?.error || '' });
      if (!r?.ok) break; // stop batch cleanly on first failure so next step re-plans!
    }
  }
  const execMs = Date.now() - tExec;
  const totalMs = Date.now() - started;

  // Auto-complete right after a clean single-purpose tool call; DO NOT cut off multi-step ("and/then/put/type/paste") goals!
  const looksMultiStep = /\b(and|then|after|put|type|paste|write|fill|click|copy|read|close|switch|scroll)\b/i.test(goal);
  const autoDone =
    execResults.length > 0 &&
    execResults.every((x) => x.ok) &&
    (safeActions.some((a) => a.action === 'search_web' || a.action === 'write_file' || a.action === 'draw_in_paint') ||
      (!looksMultiStep && safeActions.some((a) => a.action === 'open_app')));

  const execSummary = execResults.map((x) => `${x.action}${x.detail ? `(${String(x.detail).slice(0, 40)})` : ''}=${x.ok ? 'ok' : 'err'}`).join(', ') || 'none';
  if (parsed.thought || execResults.length > 0) {
    appendTurn('assistant', `[Skydive] ${String(parsed.thought || '').slice(0, 140)} [${execSummary}]`);
  }

  recordAudit({
    tool: 'skydive_v2',
    action: hasRichSemantic ? 'hybrid_semantic' : 'hybrid_vision',
    detail: `${goal.slice(0, 55)} -> ${execSummary} [${totalMs}ms]`,
    risk: hasDanger ? 'confirm_needed' : 'safe',
    ok: execResults.every((x) => x.ok),
    durationMs: totalMs,
  });

  return {
    status: 200,
    payload: {
      ok: true,
      thought: String(parsed.thought || ''),
      spoken: String(parsed.spoken || parsed.thought || ''),
      done: Boolean(parsed.done || autoDone),
      needsApproval,
      cursor: parsed.cursor || null,
      actions: safeActions,
      execResults,
      cdpConnected: cdpDom.ok,
      cdpUrl: cdpDom.url || null,
      windowTitle: uiTree.title || cap?.windowTitle || '',
      telemetry: {
        perceptionMs,
        cdpMs: cdpDom.ms || 0,
        uiaMs: uiTree.ms || 0,
        planMs,
        execMs,
        totalMs,
        mode: hasRichSemantic ? (cdpDom.ok ? 'cdp+uia' : 'uia') : 'vision',
        model: planned.model,
        batchSize: safeActions.length,
      },
    },
  };
}

export async function getHybridStatus() {
  const cdp = await probeCdp();
  return {
    cdp,
    platform: process.platform,
    features: ['WDA_EXCLUDEFROMCAPTURE', 'Win32 UI tree', 'Chrome CDP DOM fast-path', 'Batched macro planning (1-5x)'],
  };
}
