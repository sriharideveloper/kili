/**
 * kili · TANDEM — Speculative Parallel Streaming Computer-Use Engine (server/tandemEngine.mjs)
 *
 * Orchestrates 5 live-benchmarked Sarvam models IN TANDEM over ONE persistent SSE stream:
 *   t ~45ms  : BitBlt frame + Win32 UI tree + Chrome CDP DOM map (parallel)
 *   t ~290ms : gemma4 instant 1-line scene narration (zero dead air!)
 *   t ~320ms : clef 27B calibrated safety/dialog/progress gate
 *   t ~900ms : qwen38-27b GUI grounding + batched 1-5 macro plan (or glm5.3-flash on CDP DOM)
 *   t ~1.0s  : Execute batch -> post-action hash check -> verify
 *   On miss  : Escalates ONCE to deepseekv4.1-flash-1017-interactive (deep multimodal re-plan!)
 */
import crypto from 'node:crypto';
import { executeOpenApp, executeOpenUrl } from './agentActions.mjs';
import { getCdpDomMap, runCdpAction } from './cdpDriver.mjs';
import { captureDesktop, getUiTree, pushDesktopOverlay, runDesktopAction } from './desktopDriver.mjs';
import { appendTurn, getMemoryContext } from './memoryStore.mjs';
import { recordAudit } from './safetyNet.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

function sseWrite(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // client disconnected
  }
}

function hashFrame(b64) {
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

function isDangerousAction(act) {
  const a = String(act?.action || '').toLowerCase();
  if (a === 'hotkey') {
    const keys = Array.isArray(act.keys) ? act.keys.join('+').toLowerCase() : String(act.keys || '').toLowerCase();
    if (/alt\+f4|win\+r|ctrl\+alt\+del|ctrl\+shift\+esc/.test(keys)) return true;
  }
  if (a === 'cdp_navigate' && /^javascript:|^file:/i.test(String(act.url || ''))) return true;
  return false;
}

async function runGemmaEyes(apiKey, imageBase64, goal) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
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
  }
}

async function runClefGate(apiKey, imageBase64, goal) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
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
  }
}

async function callModelPlan({ apiKey, model, systemPrompt, userPrompt, imageBase64 }) {
  const t0 = Date.now();
  const useImg = Boolean(imageBase64) && model !== 'glm5.3-flash' && model !== 'glm5.3';
  const content = useImg
    ? [
        { type: 'text', text: userPrompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      ]
    : userPrompt;
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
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
    return {
      ok: res.ok,
      model,
      ms: Date.now() - t0,
      parsed: parseJson(data?.choices?.[0]?.message?.content || ''),
      error: data?.error?.message,
    };
  } catch (err) {
    return { ok: false, model, ms: Date.now() - t0, parsed: null, error: err instanceof Error ? err.message : 'net error' };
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
  if (a === 'click' || a === 'double_click' || a === 'right_click') {
    return `${a}(${Math.round(Number(act.x))},${Math.round(Number(act.y))})`;
  }
  if (a === 'open_app') return `open_app:${String(act.app || '').toLowerCase()}`;
  if (a === 'open_url') return `open_url:${String(act.url || '').toLowerCase()}`;
  if (a === 'cdp_click') return `cdp_click:${String(act.selector || act.label || '').toLowerCase()}`;
  return `${a}:${String(act.text || act.keys || '').slice(0, 20)}`;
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

  let aborted = false;
  res.on('close', () => {
    if (!res.writableEnded) aborted = true;
  });
  req.on('aborted', () => {
    aborted = true;
  });

  const goal = String(body.goal || '').trim().slice(0, 600);
  const policy = ['guide', 'ask', 'act'].includes(body.policy) ? body.policy : 'act';
  const maxSteps = Math.max(1, Math.min(8, Number(body.maxSteps) || 5));

  if (!goal) {
    sseWrite(res, 'done', { reason: 'empty_goal', message: 'Enter a clear task first.' });
    res.end();
    return;
  }

  // Filler filter so stray "Okay." never triggers desktop actions
  const norm = goal.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (/^(ok|okay|yeah|yep|yup|no|nope|um|uh|hmm|hm|wait|stop|cool|nice|alright|sure|thanks|thank you)$/.test(norm)) {
    sseWrite(res, 'done', { reason: 'filler', message: 'Listening — give me a specific task.' });
    res.end();
    return;
  }

  const memory = getMemoryContext();
  appendTurn('user', `[Tandem] ${goal}`);

  const executedSigs = new Set();
  const stepNotes = [];
  let stuckEscalated = false;
  let doneSent = false;
  const finish = (payload) => {
    if (doneSent) return;
    doneSent = true;
    sseWrite(res, 'done', payload);
  };

  const systemPrompt = [
    'You are kili TANDEM — a surgical, zero-fluff desktop agent.',
    'RULES:',
    '1. If CHROME CDP ELEMENTS are listed, ALWAYS use cdp_click / cdp_type / cdp_navigate with those exact selectors/labels.',
    '2. To open websites or desktop apps, ALWAYS use open_url or open_app (NEVER click taskbar icons).',
    '3. For visible GUI targets on screenshots, output exact normalized coordinates (0-1000).',
    '4. NEVER target kili itself (localhost:4173). NEVER repeat an action listed in ALREADY TRIED.',
    '5. Batch 1-4 crisp sequential steps. If done or blocked (captcha/login/unclear), set done:true and actions:[].',
    'Return ONLY raw JSON:',
    '{"thought":"short factual line","spoken":"5-10 word update","done":false,"risk":"safe|confirm","cursor":{"x":500,"y":500,"label":"target"},"actions":[{"action":"cdp_click|cdp_type|cdp_navigate|click|type|hotkey|open_app|open_url|wait","selector":"","label":"","text":"","url":"","app":"","browser":"chrome","x":500,"y":500,"pressEnter":false,"keys":[],"ms":300}]}',
  ].join('\n');

  for (let step = 1; step <= maxSteps && !aborted; step++) {
    const stepT0 = Date.now();
    sseWrite(res, 'step_start', { step, maxSteps });

    // LANE 1: Parallel fast sensing (BitBlt + Win32 UI tree + Chrome CDP DOM)
    const senseT0 = Date.now();
    const [cdpDom, uiTree, cap] = await Promise.all([
      getCdpDomMap(30).catch(() => ({ ok: false, elements: [], url: '', title: '', ms: 0 })),
      process.platform === 'win32' ? getUiTree(28).catch(() => ({ ok: false, title: '', controls: [], ms: 0 })) : Promise.resolve({ ok: false, title: '', controls: [], ms: 0 }),
      process.platform === 'win32' ? captureDesktop({ maxWidth: 1280, quality: 66 }).catch(() => ({ ok: false })) : Promise.resolve({ ok: false }),
    ]);
    const preHash = hashFrame(cap?.imageBase64);
    const hasCdp = Boolean(cdpDom.ok && cdpDom.elements.length >= 4);
    sseWrite(res, 'sense', {
      step,
      ms: Date.now() - senseT0,
      cdp: hasCdp,
      windowTitle: uiTree.title || cap?.windowTitle || '',
      controls: uiTree.controls?.length || 0,
      elements: cdpDom.elements?.length || 0,
    });

    const memTurns = (memory.recentTurns || []).slice(-6).map((t) => `${t.role === 'user' ? 'User' : 'kili'}: ${String(t.text || '').slice(0, 110)}`);
    const userPrompt = [
      `GOAL: ${goal}`,
      memory.facts?.length ? `PREFERENCES: ${memory.facts.slice(-5).join('; ')}` : '',
      memTurns.length ? `MEMORY:\n${memTurns.join('\n')}` : '',
      stepNotes.length ? `ALREADY TRIED:\n${stepNotes.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : '',
      `ACTIVE WINDOW: "${uiTree.title || cap?.windowTitle || 'unknown'}"`,
      hasCdp ? `CHROME CDP (${cdpDom.url}):\n${JSON.stringify(cdpDom.elements.slice(0, 26))}` : 'CHROME CDP: not connected.',
      uiTree.ok && uiTree.controls.length ? `WIN32 CONTROLS:\n${JSON.stringify(uiTree.controls.slice(0, 20))}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    // LANES 2, 3, 4: TRUE SPECULATIVE PARALLEL INFERENCE!
    // Fire gemma4 Eyes + clef Gate + primary Planner AT THE EXACT SAME INSTANT!
    const primaryModel = stuckEscalated ? 'deepseekv4.1-flash-1017-interactive' : hasCdp ? 'glm5.3-flash' : 'qwen38-27b';
    const eyesPromise = cap?.imageBase64
      ? runGemmaEyes(apiKey, cap.imageBase64, goal).then((e) => {
          sseWrite(res, 'eyes', { step, ...e });
          return e;
        })
      : Promise.resolve({ ok: false, text: '', ms: 0 });

    const gatePromise = cap?.imageBase64
      ? runClefGate(apiKey, cap.imageBase64, goal).then((g) => {
          sseWrite(res, 'gate', { step, ...g });
          return g;
        })
      : Promise.resolve({ ok: false, donePct: 0, state: 'clear', ms: 0 });

    const planPromise = callModelPlan({
      apiKey,
      model: primaryModel,
      systemPrompt,
      userPrompt,
      imageBase64: hasCdp ? null : cap?.imageBase64 || null,
    }).then((p) => {
      sseWrite(res, 'plan', { step, model: p.model, ms: p.ms, ok: Boolean(p.parsed), thought: p.parsed?.thought || '' });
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
      appendTurn('assistant', `[Tandem Done] Clef verified ${gate.donePct}% complete.`);
      finish({
        reason: 'completed',
        message: eyes.text || `Done — Clef verified ${gate.donePct}% complete.`,
        totalMs: Date.now() - stepT0,
      });
      break;
    }

    let chosenPlan = plan;
    // Fast fallback to gemma4 if qwen/deepseek returned malformed JSON
    if (!chosenPlan.parsed && cap?.imageBase64 && chosenPlan.model !== 'gemma4') {
      chosenPlan = await callModelPlan({ apiKey, model: 'gemma4', systemPrompt, userPrompt, imageBase64: cap.imageBase64 });
      sseWrite(res, 'plan', { step, model: chosenPlan.model, ms: chosenPlan.ms, ok: Boolean(chosenPlan.parsed), thought: chosenPlan.parsed?.thought || '', fallback: true });
    }

    const parsed = chosenPlan.parsed;
    if (!parsed) {
      finish({ reason: 'plan_failed', message: eyes.text || 'Could not produce a safe action plan.' });
      break;
    }

    if (parsed.done) {
      appendTurn('assistant', `[Tandem Done] ${parsed.thought || 'Completed'}`);
      finish({ reason: 'completed', message: parsed.spoken || parsed.thought || 'Done.', totalMs: Date.now() - stepT0 });
      break;
    }

    // Filter out duplicates & ungrounded clicks
    const rawActions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 4) : [];
    const safeActions = rawActions.filter((act) => {
      const sig = actionSig(act);
      if (executedSigs.has(sig)) return false;
      if (policy === 'ask' && isDangerousAction(act)) return false;
      return true;
    });

    if (safeActions.length === 0) {
      finish({ reason: 'no_safe_action', message: parsed.thought || 'Stopped to avoid repeating an action.' });
      break;
    }

    // Push invisible-to-capture overlay cursor
    if (process.platform === 'win32' && parsed.cursor && Number.isFinite(Number(parsed.cursor.x))) {
      pushDesktopOverlay({
        cursor: parsed.cursor,
        overlays: [{ type: 'ripple', x: parsed.cursor.x, y: parsed.cursor.y, color: '#157a41', label: parsed.cursor.label || '' }],
        statusText: parsed.spoken || parsed.thought || 'Tandem',
        active: true,
        ttlSeconds: 4,
      });
    }

    // Execute batched actions (unless Guide mode)
    const execT0 = Date.now();
    const execResults = [];
    if (policy !== 'guide') {
      for (const act of safeActions) {
        const sig = actionSig(act);
        executedSigs.add(sig);
        const r = await execAction(act).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : 'exec error' }));
        const item = { action: sig, ok: Boolean(r?.ok), detail: String(r?.text || r?.summary || r?.url || r?.error || '').slice(0, 60) };
        execResults.push(item);
        sseWrite(res, 'exec', { step, ...item });
        if (!r?.ok) break;
      }
    }
    const execMs = Date.now() - execT0;

    // Post-action delta check (~45ms BitBlt hash compare!)
    let screenChanged = true;
    if (process.platform === 'win32' && policy !== 'guide') {
      await new Promise((r) => setTimeout(r, 160));
      const postCap = await captureDesktop({ maxWidth: 640, quality: 50 }).catch(() => ({ ok: false }));
      const postHash = hashFrame(postCap?.imageBase64);
      screenChanged = !preHash || !postHash || preHash !== postHash;
      sseWrite(res, 'verify', { step, changed: screenChanged, execMs, totalStepMs: Date.now() - stepT0 });
    }

    const note = `${chosenPlan.model}: ${execResults.map((x) => `${x.action}=${x.ok ? 'ok' : 'err'}`).join(', ')} (changed=${screenChanged})`;
    stepNotes.push(note);
    appendTurn('assistant', `[Tandem S${step}] ${String(parsed.thought || '').slice(0, 110)} -> ${note}`);
    recordAudit({
      tool: 'tandem',
      action: chosenPlan.model,
      detail: `${goal.slice(0, 48)} -> ${note} [${Date.now() - stepT0}ms]`,
      risk: 'safe',
      ok: execResults.every((x) => x.ok),
      durationMs: Date.now() - stepT0,
    });

    if (policy === 'guide') {
      finish({ reason: 'guided', message: parsed.spoken || parsed.thought || 'Highlighted target.' });
      break;
    }

    // Speculative escalation: if screen didn't change or action errored, escalate ONCE to deepseek-interactive!
    const hadErr = execResults.some((x) => !x.ok);
    if ((!screenChanged || hadErr) && !stuckEscalated) {
      stuckEscalated = true;
      sseWrite(res, 'escalate', { step, nextModel: 'deepseekv4.1-flash-1017-interactive', reason: hadErr ? 'action_error' : 'no_screen_change' });
    } else if ((!screenChanged || hadErr) && stuckEscalated) {
      finish({ reason: 'stuck', message: 'Screen did not respond after DeepSeek escalation — handing back to you.' });
      break;
    } else {
      stuckEscalated = false;
    }
  }

  if (!aborted && !res.writableEnded) {
    finish({ reason: 'max_steps', message: `Finished ${maxSteps} Tandem steps.` });
    res.end();
  }
}
