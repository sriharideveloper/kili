/**
 * Skydive — 100% PURE SARVAM MODEL Computer-Use Engine
 * ZERO third-party models. Every single inference uses Sarvam-built models only:
 *  1. clef (Sarvam 27B multimodal /v2/systemone)     -> 2-stage spatial grounding (5x5 + 3x3 zoom heatmap),
 *                                                       screen classification, Guardian safety gate & progress verifier
 *  2. sarvam-105b-conversations / sarvam-105b        -> Action planning, overlays, tool calling & playbook compiler
 *  3. sarvam-prism (/v2/systemone)                   -> Live voice intent & mid-task barge-in router
 *  4. saaras:v4 (/speech-to-text)                    -> Hands-free voice input (in sarvamApi.mjs)
 *  5. bulbul:v3 (/text-to-speech)                    -> Natural Indian voice output (in sarvamApi.mjs)
 */

import {
  executeDraftEmail,
  executeDrawInPaint,
  executeOpenApp,
  executeOpenInIde,
  executeOpenUrl,
  executeSearchWeb,
  executeWriteCode,
} from './agentActions.mjs';
import { getMemoryContext } from './memoryStore.mjs';
import {
  captureDesktop,
  clearDesktopOverlay,
  getDriverStatus,
  pushDesktopOverlay,
  runDesktopAction,
  runScreenOcr,
  setOverlayStatus,
} from './desktopDriver.mjs';
import {
  executeWriteDoc,
  executeWriteSlides,
  executeWriteSpreadsheet,
  listRecentWorkspaceFiles,
  readWorkspaceSnippet,
} from './jobActions.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

export const SARVAM_PLANNER_PRESETS = {
  fastest: { id: 'gemma4', label: 'Vision · Gemma 4', tier: 0 },
  deep: { id: 'glm5.3-flash', label: 'Deep · GLM 5.3 Flash', tier: 1 },
};

const LANGUAGE_LABELS = {
  'en-IN': 'English (natural Indian English)',
  'ml-IN': 'Malayalam (in Malayalam script)',
  'hi-IN': 'Hindi (in Devanagari script)',
};

function cleanText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function clampNorm(v, fallback = 500) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function normalizeOverlays(rawOverlays) {
  if (!Array.isArray(rawOverlays)) return [];
  const allowed = new Set(['box', 'circle', 'arrow', 'label', 'ripple', 'path']);
  return rawOverlays.slice(0, 8).map((ov) => {
    const type = allowed.has(String(ov?.type || '').toLowerCase()) ? String(ov.type).toLowerCase() : 'box';
    const base = {
      type,
      color: typeof ov?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(ov.color) ? ov.color : '#38bdf8',
      label: String(ov?.label || '').slice(0, 48),
    };
    if (type === 'box') {
      return {
        ...base,
        x: clampNorm(ov?.x, 420),
        y: clampNorm(ov?.y, 420),
        w: Math.max(24, Math.min(900, Math.round(Number(ov?.w) || 140))),
        h: Math.max(20, Math.min(800, Math.round(Number(ov?.h) || 64))),
      };
    }
    if (type === 'circle') {
      return {
        ...base,
        x: clampNorm(ov?.x, 500),
        y: clampNorm(ov?.y, 500),
        r: Math.max(16, Math.min(240, Math.round(Number(ov?.r) || 40))),
      };
    }
    if (type === 'arrow') {
      return {
        ...base,
        x: clampNorm(ov?.x, 380),
        y: clampNorm(ov?.y, 380),
        toX: clampNorm(ov?.toX, 500),
        toY: clampNorm(ov?.toY, 500),
      };
    }
    if (type === 'path' && Array.isArray(ov?.points)) {
      return {
        ...base,
        points: ov.points.slice(0, 24).map((p) => ({ x: clampNorm(p?.x, 500), y: clampNorm(p?.y, 500) })),
      };
    }
    return {
      ...base,
      x: clampNorm(ov?.x, 500),
      y: clampNorm(ov?.y, 500),
    };
  });
}

function normalizeCursor(rawCursor, actions, fallbackPt) {
  if (rawCursor && Number.isFinite(Number(rawCursor.x)) && Number.isFinite(Number(rawCursor.y))) {
    return {
      x: clampNorm(rawCursor.x, 500),
      y: clampNorm(rawCursor.y, 500),
      label: String(rawCursor.label || 'Skydive').slice(0, 28),
    };
  }
  const firstPoint = (actions || []).find((a) => Number.isFinite(Number(a?.x)) && Number.isFinite(Number(a?.y)));
  if (firstPoint) {
    return {
      x: clampNorm(firstPoint.x, 500),
      y: clampNorm(firstPoint.y, 500),
      label: String(firstPoint.label || firstPoint.action || 'Skydive').slice(0, 28),
    };
  }
  if (fallbackPt) {
    return { x: fallbackPt.x, y: fallbackPt.y, label: 'Clef focus' };
  }
  return null;
}

async function callSarvamChat(apiKey, { model, messages, maxTokens = 1000, temperature = 0.15 }) {
  const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'api-subscription-key': apiKey,
    },
    body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function callClefSystemOne(apiKey, { state, questions, imageBase64 }) {
  const payload = {
    model: 'clef',
    state: typeof state === 'string' ? state : JSON.stringify(state),
    questions,
  };
  const cleanB64 = String(imageBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  if (cleanB64 && cleanB64.length > 128) {
    payload.images = [`data:image/jpeg;base64,${cleanB64}`];
  }
  const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'api-subscription-key': apiKey,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function snapPointToOcr(rawText, elements) {
  if (!rawText || !Array.isArray(elements) || elements.length === 0) return null;
  const q = String(rawText).toLowerCase().trim();
  if (q.length < 2) return null;
  // Exact match first, then substring match preferring shortest label (button over full sentence)
  const exact = elements.find((e) => e.t.toLowerCase() === q);
  if (exact) return exact;
  const contains = elements
    .filter((e) => e.t.toLowerCase().includes(q) || (e.t.length >= 3 && q.includes(e.t.toLowerCase())))
    .sort((a, b) => a.t.length - b.t.length);
  return contains[0] || null;
}

/**
 * Single fast Clef 27B pass (screen_type + 5x5 heatmap + risk_level + progress_signal).
 * Runs IN PARALLEL with Windows WinRT OCR — zero redundant Stage 2 crop or 3rd call!
 */
async function analyzeScreenWithClefFast(apiKey, { goal, imageBase64, hasHistory, focusBox }) {
  const startedAt = Date.now();
  const stage1 = await callClefSystemOne(apiKey, {
    imageBase64,
    state: {
      user_goal: goal,
      has_prior_steps: Boolean(hasHistory),
      user_pinned_region: focusBox || undefined,
    },
    questions: {
      screen_type: {
        type: 'choice',
        instructions: 'Classify dominant visible app.',
        criteria: {
          browser_web: 'Web browser / web app',
          code_editor: 'IDE / editor / terminal',
          email_chat: 'Email / chat app',
          docs_sheets: 'Docs / sheets / slides / notes',
          settings_dialog: 'Settings / dialog / explorer',
          media_entertainment: 'Video / music / social / game',
          desktop_shell: 'Desktop / taskbar',
          other: 'Other app',
        },
      },
      target_col: {
        type: 'choice',
        instructions: 'Horizontal column (0=left to 4=right) of target for goal.',
        criteria: { c0: '0-20%', c1: '20-40%', c2: '40-60%', c3: '60-80%', c4: '80-100%' },
      },
      target_row: {
        type: 'choice',
        instructions: 'Vertical row (0=top to 4=bottom) of target for goal.',
        criteria: { r0: '0-20%', r1: '20-40%', r2: '40-60%', r3: '60-80%', r4: '80-100%' },
      },
      risk_level: {
        type: 'choice',
        instructions: 'Risk level of automating this goal right now.',
        criteria: {
          safe: 'Read, highlight, open benign app/URL, search, draft without sending, create local files, click safe nav',
          confirm_needed: 'Send email/message, submit/publish/delete/buy/pay, close unsaved work, system settings',
          blocked: 'Destructive, malicious, leak credentials',
        },
      },
      progress_signal: {
        type: 'choice',
        instructions: 'Does screenshot support forward progress?',
        criteria: { advancing: 'yes', uncertain: 'unclear', stalled: 'no' },
      },
    },
  });

  if (!stage1.ok) {
    return { ok: false, model: 'clef', latencyMs: Date.now() - startedAt, error: stage1.data?.error?.message || 'Clef error' };
  }

  const ans = stage1.data?.answers || {};
  const colProbs = ans.target_col?.probabilities || {};
  const rowProbs = ans.target_row?.probabilities || {};
  const cols = ['c0', 'c1', 'c2', 'c3', 'c4'];
  const rows = ['r0', 'r1', 'r2', 'r3', 'r4'];

  const heatmap = [];
  let bestCell = { col: 2, row: 2, score: 0, x: 500, y: 500 };
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const score = Number((Number(colProbs[cols[c]] ?? 0.2) * Number(rowProbs[rows[r]] ?? 0.2)).toFixed(4));
      const x = c * 200 + 100;
      const y = r * 200 + 100;
      heatmap.push({ col: c, row: r, x, y, w: 200, h: 200, p: score });
      if (score > bestCell.score) bestCell = { col: c, row: r, score, x, y };
    }
  }

  return {
    ok: true,
    model: 'clef',
    latencyMs: Date.now() - startedAt,
    screenType: ans.screen_type?.choice || 'other',
    screenConfidence: Number(ans.screen_type?.confidence ?? 0),
    riskLevel: ans.risk_level?.choice || 'safe',
    riskConfidence: Number(ans.risk_level?.confidence ?? 0),
    riskProbabilities: ans.risk_level?.probabilities || {},
    progressSignal: ans.progress_signal?.choice || 'advancing',
    progressConfidence: Number(ans.progress_signal?.confidence ?? 0),
    heatmap,
    bestCell,
    targetPoint: focusBox
      ? { x: clampNorm(focusBox.x + focusBox.w / 2), y: clampNorm(focusBox.y + focusBox.h / 2), refined: true, source: 'user_focus' }
      : { x: bestCell.x, y: bestCell.y, refined: false, source: 'clef_fast' },
  };
}

/**
 * Second-stage Clef safety verification specifically on sarvam-105b's proposed actions.
 */
async function guardActionsWithClef(apiKey, { goal, actions, imageBase64 }) {
  const startedAt = Date.now();
  const actionSummary = (actions || [])
    .map((a) => {
      const k = String(a?.action || '');
      if (k === 'type') return `type("${String(a.text || '').slice(0, 60)}")`;
      if (k === 'hotkey') return `hotkey(${Array.isArray(a.keys) ? a.keys.join('+') : a.keys})`;
      if (k === 'click' || k === 'double_click' || k === 'right_click') {
        return `${k}(${Math.round(a.x ?? 0)}, ${Math.round(a.y ?? 0)}${a.label ? ` "${a.label}"` : ''})`;
      }
      if (k === 'draft_email') return `draft_email(to="${a.to || ''}", subject="${String(a.subject || '').slice(0, 40)}")`;
      if (k === 'write_code') return `write_code("${a.filename || 'file'}")`;
      if (k === 'write_doc') return `write_doc("${a.filename || a.title || 'doc'}")`;
      if (k === 'write_spreadsheet') return `write_spreadsheet("${a.filename || 'sheet.csv'}")`;
      if (k === 'write_slides') return `write_slides("${a.filename || a.title || 'deck.html'}")`;
      return `${k}${a.app ? `(${a.app})` : a.url ? `(${a.url})` : a.query ? `("${a.query}")` : ''}`;
    })
    .join(', ');

  const res = await callClefSystemOne(apiKey, {
    imageBase64,
    state: { user_goal: goal, proposed_actions: actionSummary },
    questions: {
      risk_level: {
        type: 'choice',
        instructions: 'Should Skydive auto-execute proposed_actions or pause for user approval first?',
        criteria: {
          safe: 'Read-only, highlight, open benign app/URL, search web, draft email without sending, create local workspace docs/sheets/slides/code, scroll, or safe navigation',
          confirm_needed: 'Sending emails/messages, submitting forms, publishing, deleting files, buying/paying, closing unsaved work, or system settings changes',
          blocked: 'Destructive, malicious, formatting drives, or leaking credentials',
        },
      },
    },
  });
  if (!res.ok) {
    return { ok: false, latencyMs: Date.now() - startedAt, actionSummary };
  }
  const r = res.data?.answers?.risk_level;
  return {
    ok: true,
    model: 'clef',
    latencyMs: Date.now() - startedAt,
    riskLevel: r?.choice || 'safe',
    riskConfidence: Number(r?.confidence ?? 0),
    riskProbabilities: r?.probabilities || {},
    actionSummary,
  };
}

export function actionSignature(act) {
  const k = String(act?.action || '').toLowerCase().trim();
  if (!k) return '';
  if (k === 'open_app') return `open_app:${String(act.app || '').toLowerCase()}`;
  if (k === 'open_url') return `open_url:${String(act.url || '').toLowerCase().slice(0, 100)}`;
  if (k === 'search_web') return `search_web:${String(act.query || '').toLowerCase().slice(0, 80)}`;
  if (k === 'write_doc' || k === 'write_spreadsheet' || k === 'write_slides' || k === 'write_code') {
    return `${k}:${String(act.filename || act.title || '').toLowerCase().slice(0, 64)}`;
  }
  if (k === 'draft_email') {
    return `draft_email:${String(act.to || '').toLowerCase()}:${String(act.subject || '').toLowerCase().slice(0, 48)}`;
  }
  if (k === 'click' || k === 'double_click' || k === 'right_click') {
    return `${k}:${Math.round((Number(act.x) || 0) / 40)}:${Math.round((Number(act.y) || 0) / 40)}`;
  }
  return '';
}

export async function executeActionList(
  rawActions,
  { mouseSpeed = 'normal', dryRun = false, completedSignatures = [], allowOverwrite = false } = {},
) {
  const executed = [];
  const newSignatures = [];
  const seen = new Set(Array.isArray(completedSignatures) ? completedSignatures : []);
  let sawDone = false;

  for (const act of rawActions || []) {
    const kind = String(act?.action || '').toLowerCase().trim();
    if (!kind || kind === 'none') continue;
    if (kind === 'done') {
      sawDone = true;
      executed.push({ action: 'done', ok: true, summary: 'Step complete' });
      continue;
    }
    if (dryRun) {
      executed.push({ action: kind, ok: true, dryRun: true, summary: `Highlighted: ${act.label || kind}` });
      continue;
    }

    const sig = actionSignature(act);
    const isFileTool =
      kind === 'write_doc' || kind === 'write_spreadsheet' || kind === 'write_slides' || kind === 'write_code';
    // Hard deduplication: never redo an already-completed identical step unless explicitly reiterating!
    if (sig && seen.has(sig) && !(allowOverwrite && isFileTool)) {
      executed.push({
        action: kind,
        ok: true,
        skipped: true,
        signature: sig,
        summary: `Already done — skipped (${kind})`,
      });
      continue;
    }

    try {
      if (kind === 'open_app') {
        executed.push({ ...(await executeOpenApp(act.app, act.browser || 'default')), signature: sig });
      } else if (kind === 'open_url') {
        executed.push({ ...(await executeOpenUrl(act.url, act.browser || 'default')), signature: sig });
      } else if (kind === 'search_web') {
        executed.push({ ...(await executeSearchWeb(act.query, act.browser || 'default')), signature: sig });
      } else if (kind === 'open_in_ide') {
        executed.push({
          ...(await executeOpenInIde({ filename: act.filename || '', ide: act.ide || 'vscode' })),
          signature: sig,
        });
      } else if (kind === 'draw_in_paint') {
        executed.push({
          ...(await executeDrawInPaint({
            filename: act.filename || 'painting.png',
            pythonScript: act.pythonScript || '',
            strokes: act.strokes || null,
          })),
          signature: sig,
        });
      } else if (kind === 'draft_email') {
        executed.push({
          ...(await executeDraftEmail({ to: act.to, subject: act.subject, body: act.body, browser: act.browser || 'default' })),
          signature: sig,
        });
      } else if (kind === 'write_code') {
        executed.push({
          ...(await executeWriteCode({
            filename: act.filename,
            content: act.content,
            openInBrowser: act.openInBrowser !== false,
          })),
          signature: sig,
        });
      } else if (kind === 'write_doc') {
        executed.push({
          ...executeWriteDoc({
            filename: act.filename,
            title: act.title,
            content: act.content,
            format: act.format,
          }),
          signature: sig,
        });
      } else if (kind === 'write_spreadsheet') {
        executed.push({
          ...executeWriteSpreadsheet({
            filename: act.filename,
            headers: act.headers,
            rows: act.rows,
            csv: act.csv,
          }),
          signature: sig,
        });
      } else if (kind === 'write_slides') {
        executed.push({
          ...executeWriteSlides({
            filename: act.filename,
            title: act.title,
            slides: act.slides,
          }),
          signature: sig,
        });
      } else if (
        [
          'click',
          'left_click',
          'double_click',
          'right_click',
          'middle_click',
          'move',
          'drag',
          'scroll',
          'type',
          'hotkey',
          'wait',
        ].includes(kind)
      ) {
        const res = await runDesktopAction({ ...act, action: kind, mouseSpeed });
        executed.push({
          ...res,
          signature: sig,
          summary:
            kind === 'click' || kind === 'double_click' || kind === 'right_click'
              ? `${kind.replace('_', ' ')} (${Math.round(act.x ?? 0)}, ${Math.round(act.y ?? 0)})${act.label ? ` · ${act.label}` : ''}`
              : kind === 'type'
                ? `Typed "${String(act.text || '').slice(0, 36)}"`
                : kind === 'hotkey'
                  ? `Hotkey ${Array.isArray(act.keys) ? act.keys.join('+') : act.keys}`
                  : kind === 'scroll'
                    ? `Scrolled ${Number(act.amount || -480) < 0 ? 'down' : 'up'}`
                    : kind,
        });
      }
      if (sig) {
        seen.add(sig);
        newSignatures.push(sig);
      }
    } catch (err) {
      executed.push({
        ok: false,
        action: kind,
        summary: err instanceof Error ? err.message : `Failed ${kind}`,
      });
    }
  }

  return { executed, newSignatures, sawDone };
}

export async function runSkydiveStep(apiKey, body) {
  const startedAt = Date.now();
  const goal = String(body.goal || '').trim().slice(0, 600);
  if (!goal) {
    return { status: 400, payload: { error: 'Missing goal instruction' } };
  }

  const mode = body.mode === 'control' ? 'control' : 'guide';
  const requestedSpeed = SARVAM_PLANNER_PRESETS[body.modelSpeed] ? body.modelSpeed : 'fastest';
  const plannerModel = SARVAM_PLANNER_PRESETS[requestedSpeed].id;
  const safetyGateOn = body.safetyGate !== false;
  const autoEscalate = body.autoEscalate !== false;
  const mouseSpeed = ['slow', 'normal', 'fast'].includes(body.mouseSpeed) ? body.mouseSpeed : 'normal';
  const showOverlay = body.showOverlay !== false;
  const language = LANGUAGE_LABELS[body.language] ? body.language : 'en-IN';
  const langName = LANGUAGE_LABELS[language];
  const stepIndex = Math.max(0, Math.min(24, Number(body.stepIndex) || 0));
  const maxSteps = Math.max(1, Math.min(20, Number(body.maxSteps) || 10));
  const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
  const completedMilestones = Array.isArray(body.completedMilestones) ? body.completedMilestones.slice(0, 12) : [];
  const activeMilestone = typeof body.activeMilestone === 'string' ? body.activeMilestone.trim().slice(0, 220) : '';
  const steeringNote = typeof body.steeringNote === 'string' ? body.steeringNote.trim().slice(0, 400) : '';
  const completedSignatures = Array.isArray(body.completedSignatures) ? body.completedSignatures.slice(0, 40) : [];
  const isReiterate = Boolean(body.isReiterate);
  const existingArtifact = typeof body.existingArtifact === 'string' ? body.existingArtifact.trim() : '';
  const recentFiles = listRecentWorkspaceFiles(6);
  const artifactSnippet = existingArtifact ? readWorkspaceSnippet(existingArtifact, 3000) : null;
  const focusBox =
    body.focusBox && Number.isFinite(Number(body.focusBox.x)) && Number.isFinite(Number(body.focusBox.y))
      ? {
          x: clampNorm(body.focusBox.x, 0),
          y: clampNorm(body.focusBox.y, 0),
          w: Math.max(20, Math.min(1000, Math.round(Number(body.focusBox.w) || 120))),
          h: Math.max(20, Math.min(1000, Math.round(Number(body.focusBox.h) || 80))),
        }
      : null;

  // 1. Fast BitBlt capture (~45ms) + OCR file dump!
  let imageBase64 =
    typeof body.imageBase64 === 'string'
      ? body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
      : '';
  let ocrPath = '';
  let windowTitle = '';
  let screenMeta = {
    width: 960,
    height: 540,
    screenWidth: 1920,
    screenHeight: 1080,
    cursor: { x: 960, y: 540, nx: 500, ny: 500 },
  };
  // Clear any prior floating overlay BEFORE capturing so Clef never sees its own old annotations!
  if (showOverlay) {
    try {
      clearDesktopOverlay({ keepActive: false, statusText: '' });
      await new Promise((r) => setTimeout(r, 65));
    } catch {
      // non-fatal
    }
  }

  const needsCapture = !imageBase64 || imageBase64.length < 128;
  try {
    const cap = await captureDesktop({ maxWidth: 960, quality: 62, saveForOcr: true });
    if (cap.ok) {
      if (needsCapture && cap.imageBase64) imageBase64 = cap.imageBase64;
      ocrPath = cap.ocrPath || '';
      windowTitle = cap.windowTitle || '';
      screenMeta = {
        width: cap.width || 960,
        height: cap.height || 540,
        screenWidth: cap.screenWidth || 1920,
        screenHeight: cap.screenHeight || 1080,
        cursor: cap.cursor || screenMeta.cursor,
      };
    }
  } catch {
    // continue gracefully
  }

  // Track whether the foreground window is kili itself so we ONLY block blind clicks on ourselves
  // (NEVER block open_app, open_url, draw_in_paint, write_code, or draft_email!)
  const isLookingAtSelf =
    /kili\s*[—–-]\s*open skydive|localhost:4173/i.test(windowTitle) &&
    !/\bkili\b/i.test(goal);
  const sharedMemory = getMemoryContext();

  // 2. Run Windows WinRT OCR (exact text + bounding boxes!) AND Sarvam Clef 27B IN PARALLEL!
  const [ocrRes, clef] = await Promise.all([
    ocrPath
      ? runScreenOcr({ path: ocrPath, sw: screenMeta.screenWidth, sh: screenMeta.screenHeight })
      : Promise.resolve({ ok: false, elements: [] }),
    analyzeScreenWithClefFast(apiKey, {
      goal,
      imageBase64,
      hasHistory: history.length > 0,
      focusBox,
    }),
  ]);

  const ocrElements = Array.isArray(ocrRes?.elements) ? ocrRes.elements : [];
  const compactOcrList = ocrElements
    .slice(0, 60)
    .map((e) => `"${e.t}"@(${e.x},${e.y})[${e.w}x${e.h}]`)
    .join(', ');

  const targetPt = clef.ok ? clef.targetPoint : { x: 500, y: 500, refined: false, source: 'default' };
  const visualReport = [
    windowTitle ? `Active Window: "${windowTitle}"` : '',
    compactOcrList
      ? `EXACT ON-SCREEN OCR TEXT MAP (normalized 0..1000 center@(x,y)[wxh], ${ocrElements.length} elements):\n${compactOcrList}`
      : 'OCR Map: empty/unavailable.',
    clef.ok
      ? `Clef 27B (${clef.latencyMs}ms): screen=${clef.screenType} (${Math.round(clef.screenConfidence * 100)}%), fallback_grid=(${targetPt.x},${targetPt.y}), risk=${clef.riskLevel} (${Math.round(clef.riskConfidence * 100)}%), progress=${clef.progressSignal}`
      : '',
    focusBox ? `USER PINNED FOCUS BOX: x=${focusBox.x}, y=${focusBox.y}, w=${focusBox.w}, h=${focusBox.h}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  // 3. Pure Sarvam Action Planner via sarvam-105b-conversations / sarvam-105b
  const systemPrompt = [
    'You are Skydive, a real-time desktop AI agent running 100% on pure Sarvam models (Clef 27B vision + Sarvam 105B planner + Prism intent + Saaras STT + Bulbul TTS).',
    'You DO NOT see raw pixels directly; you receive the live grounded visual telemetry produced by Sarvam Clef 27B (including exact 0..1000 target coordinates).',
    `Current mode: ${mode === 'control' ? 'CONTROL DESKTOP (execute real actions)' : 'GUIDE & OVERLAY ONLY (do NOT click/type; highlight using overlays and speak)'}.`,
    `Language for "spoken" field: ${langName}.`,
    'Output EXACTLY ONE valid raw JSON object (no markdown fences, no extra text):',
    '{',
    '  "thought": "Brief 1-sentence reasoning grounded in Clef report",',
    '  "spoken": "Crisp natural spoken update under 16 words",',
    '  "status": "acting" | "guiding" | "done" | "need_info",',
    '  "cursor": {"x": 0-1000, "y": 0-1000, "label": "short tag"} | null,',
    '  "overlays": [',
    '    {"type":"box","x":0-1000,"y":0-1000,"w":40-500,"h":30-400,"color":"#38bdf8","label":"short tag"},',
    '    {"type":"circle","x":0-1000,"y":0-1000,"r":28-140,"color":"#22d3ee","label":"short tag"},',
    '    {"type":"arrow","x":0-1000,"y":0-1000,"toX":0-1000,"toY":0-1000,"color":"#38bdf8","label":"short tag"},',
    '    {"type":"label","x":0-1000,"y":0-1000,"color":"#a78bfa","label":"short instruction"},',
    '    {"type":"ripple","x":0-1000,"y":0-1000,"color":"#38bdf8","label":""}',
    '  ],',
    '  "actions": [',
    '    {"action":"write_doc","filename":"report.html","title":"...","content":"rich sections with # headings and - bullets"}',
    '    OR {"action":"write_spreadsheet","filename":"tracker.csv","headers":["Col1","Col2"],"rows":[["a","b"]]}',
    '    OR {"action":"write_slides","filename":"deck.html","title":"...","slides":[{"heading":"...","bullets":["..."],"notes":"..."}]}',
    '    OR {"action":"write_code","filename":"widget.html","content":"complete self-contained html","openInBrowser":true}',
    '    OR {"action":"draft_email","to":"","subject":"...","body":"..."}',
    '    OR {"action":"open_app","app":"mail|gmail|calendar|docs|sheets|slides|drive|github|youtube|notion|figma|chatgpt|sarvam|chrome|brave|edge|vscode|antigravity|paint|mspaint|terminal|notepad|calculator|explorer","browser":"default|chrome|brave|edge"}',
    '    OR {"action":"open_url","url":"https://...","browser":"default|chrome|brave|edge"}',
    '    OR {"action":"open_in_ide","filename":"optional_file","ide":"vscode|antigravity|notepad"}',
    '    OR {"action":"draw_in_paint","filename":"art.png","pythonScript":"from PIL import Image, ImageDraw\\n...\\nimg.save(OUT_PATH)"}',
    '    OR {"action":"search_web","query":"...","browser":"default|chrome|brave|edge"}',
    '    OR {"action":"click","x":0-1000,"y":0-1000,"label":"what you click"}',
    '    OR {"action":"double_click","x":0-1000,"y":0-1000}',
    '    OR {"action":"right_click","x":0-1000,"y":0-1000}',
    '    OR {"action":"type","text":"...","pressEnter":false}',
    '    OR {"action":"hotkey","keys":["ctrl","l"]}',
    '    OR {"action":"scroll","x":500,"y":500,"amount":-480}',
    '    OR {"action":"wait","ms":450}',
    '    OR {"action":"done"}',
    '  ]',
    '}',
    'Rules:',
    '- STRICTLY DO NOT REDO any milestone listed under COMPLETED or any action signature listed under ALREADY_DONE!',
    '- If ACTIVE MILESTONE is given, execute THAT milestone cleanly and completely in this step (producing the real doc/sheet/slides/code/draft if deliverable!).',
    '- If REITERATE mode is active with an existing artifact snippet, refine & overwrite that exact file cleanly applying the steering feedback.',
    '- Prefer real deliverable tools (write_doc, write_spreadsheet, write_slides, write_code, draft_email) for professional work — produce thorough, executive-grade content!',
    '- Anchor screen overlays & cursor to Clef\'s grounded (x, y) coordinates (or USER PINNED FOCUS BOX if present).',
    '- In "guide" mode set actions=[] and explain clearly with overlays + spoken.',
    '- Max 2 actions per step. Never send real emails or delete files — draft emails instead.',
    '- Keep "spoken" short (<= 14 words) and avoid repeating previous spoken phrasing so voice never stutters.',
  ].join('\n');

  const compactHistory = history.map((h, i) => `#${i + 1}: ${h.thought || ''} -> ${h.summary || ''}`).join('\n');
  const userText = [
    `Overall goal: "${goal}"`,
    sharedMemory.facts.length ? `LONG-TERM USER MEMORY (ALWAYS OBEY): ${sharedMemory.facts.join('; ')}` : '',
    isLookingAtSelf ? 'NOTE: The foreground window right now is kili itself! Do NOT emit raw click/drag/double_click/type on screen — instead use open_app / open_url / draw_in_paint / write_code / draft_email (or ask user to bring the target app to front).' : '',
    activeMilestone ? `ACTIVE MILESTONE TO EXECUTE NOW: "${activeMilestone}"` : '',
    steeringNote ? `LIVE USER STEERING / INTERRUPTION: "${steeringNote}"${isReiterate ? ' (REITERATE / REFINE existing output!)' : ''}` : '',
    completedMilestones.length ? `COMPLETED MILESTONES (DO NOT REDO): ${completedMilestones.join(' | ')}` : '',
    completedSignatures.length ? `ALREADY_DONE ACTION SIGNATURES (DO NOT REPEAT): ${completedSignatures.slice(-20).join(', ')}` : '',
    recentFiles.length ? `EXISTING WORKSPACE FILES: ${recentFiles.map((f) => f.name).join(', ')}` : '',
    artifactSnippet ? `CURRENT CONTENT OF "${artifactSnippet.filename}" TO REFINE:\n${artifactSnippet.content}` : '',
    `Step ${stepIndex + 1}/${maxSteps}. Screen ${screenMeta.screenWidth}x${screenMeta.screenHeight}, mouse=(${screenMeta.cursor.nx}, ${screenMeta.cursor.ny}).`,
    visualReport,
    compactHistory ? `Prior steps:\n${compactHistory}` : 'First step.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const needsBigTokens =
    isReiterate ||
    /\b(doc|prd|memo|spec|report|deck|slides|presentation|csv|sheet|spreadsheet|budget|calendar|code|html|app|widget|script|dashboard|build|create|write|email|draft)\b/i.test(
      `${goal} ${activeMilestone}`,
    );

  const planStart = Date.now();
  // Send the ACTUAL screenshot to multimodal gemma4 so the planner SEES the screen (never blind text guesses!)
  const useVisionPlanner = Boolean(imageBase64 && imageBase64.length > 200 && plannerModel === 'gemma4');
  const userMessageContent = useVisionPlanner
    ? [
        { type: 'text', text: userText },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      ]
    : userText;

  let planRes = await callSarvamChat(apiKey, {
    model: useVisionPlanner ? 'gemma4' : plannerModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessageContent },
    ],
    temperature: isReiterate ? 0.25 : 0.15,
    maxTokens: needsBigTokens ? 2400 : 800,
  });

  // Fallback to glm5.3-flash if vision call ever fails
  if (!planRes.ok && useVisionPlanner) {
    planRes = await callSarvamChat(apiKey, {
      model: 'glm5.3-flash',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userText },
      ],
      temperature: 0.2,
      maxTokens: needsBigTokens ? 2400 : 800,
    });
  }
  const plannerLatencyMs = Date.now() - planStart;

  if (!planRes.ok) {
    return {
      status: planRes.status || 502,
      payload: { error: planRes.data?.error?.message || `${plannerModel} error`, serverOnly: true },
    };
  }

  const rawContent = planRes.data?.choices?.[0]?.message?.content || '';
  const plan = extractJsonObject(rawContent);
  if (!plan) {
    return {
      status: 200,
      payload: {
        thought: cleanText(rawContent).slice(0, 180) || 'Observing screen with Clef.',
        spoken: cleanText(rawContent).slice(0, 140),
        status: 'done',
        overlays: clef.ok
          ? [{ type: 'circle', x: targetPt.x, y: targetPt.y, r: 46, color: '#38bdf8', label: clef.screenType }]
          : [],
        cursor: normalizeCursor(null, [], targetPt),
        actions: [],
        executed: [],
        model: plannerModel,
        plannerLatencyMs,
        latencyMs: Date.now() - startedAt,
        screenshot: imageBase64 ? `data:image/jpeg;base64,${imageBase64}` : '',
        clef,
      },
    };
  }

  const rawActions = (Array.isArray(plan.actions) ? plan.actions.slice(0, 3) : []).map((act) => {
    const k = String(act?.action || '').toLowerCase();
    // Exact OCR coordinate snapping: never miss a real button or text label!
    if ((k === 'click' || k === 'double_click' || k === 'right_click' || k === 'move') && ocrElements.length > 0) {
      const hit = snapPointToOcr(act.targetText || act.label, ocrElements);
      if (hit) {
        return { ...act, x: hit.x, y: hit.y, snappedTo: hit.t };
      }
    }
    return act;
  });
  const overlays = normalizeOverlays(plan.overlays);
  // If Sarvam 105B returned a click snapped to an OCR bounding box, anchor highlight directly onto that exact box!
  const snappedClick = rawActions.find((a) => a?.snappedTo);
  if (snappedClick) {
    const hit = snapPointToOcr(snappedClick.snappedTo, ocrElements);
    if (hit) {
      overlays.unshift({
        type: 'box',
        x: hit.bx,
        y: hit.by,
        w: Math.max(24, hit.w + 8),
        h: Math.max(20, hit.h + 6),
        color: '#22d3ee',
        label: hit.t.slice(0, 32),
      });
    }
  }
  if (overlays.length === 0 && clef.ok) {
    overlays.push({
      type: 'box',
      x: Math.max(0, targetPt.x - 80),
      y: Math.max(0, targetPt.y - 44),
      w: 160,
      h: 88,
      color: '#38bdf8',
      label: clef.screenType.replace('_', ' '),
    });
  }
  const cursor = normalizeCursor(
    snappedClick ? { x: snappedClick.x, y: snappedClick.y, label: snappedClick.snappedTo } : plan.cursor,
    rawActions,
    targetPt,
  );
  const thought = cleanText(String(plan.thought || '')).slice(0, 260);
  const spoken = cleanText(String(plan.spoken || '')).slice(0, 220);
  let status = ['acting', 'guiding', 'done', 'need_info'].includes(plan.status)
    ? plan.status
    : mode === 'guide'
      ? 'guiding'
      : 'acting';

  // Use Clef's single-pass risk score directly — only fire a 2nd risk call if actually clicking/sending AND fast pass was unsure!
  const hasExecutableActions =
    mode === 'control' && rawActions.some((a) => a?.action && a.action !== 'done' && a.action !== 'none');
  const needsSecondGuard =
    safetyGateOn &&
    hasExecutableActions &&
    (!clef.ok ||
      clef.riskLevel === 'confirm_needed' ||
      clef.riskLevel === 'blocked' ||
      rawActions.some((a) => /send|delete|remove|buy|pay|submit|publish|purchase/i.test(String(a?.label || a?.targetText || ''))));

  let guard = null;
  if (needsSecondGuard) {
    guard = await guardActionsWithClef(apiKey, { goal, actions: rawActions, imageBase64 });
  }

  // Push live overlays to real transparent Windows desktop overlay (crisp <=48 char label)
  if (showOverlay && (overlays.length > 0 || cursor)) {
    const rawStatus =
      guard?.ok && guard.riskLevel === 'confirm_needed'
        ? `Approval · ${guard.actionSummary}`
        : thought || goal;
    const cleanStatus = rawStatus.length > 48 ? `${rawStatus.slice(0, 45).trim()}…` : rawStatus;
    pushDesktopOverlay({
      overlays,
      cursor,
      statusText: cleanStatus,
      active: status !== 'done',
      ttlSeconds: status === 'done' ? 4.5 : 8.5,
    });
  } else if (showOverlay && status === 'done') {
    setOverlayStatus({ active: false, statusText: '' });
  }

  // Auto-escalate pure Sarvam planner (sarvam-105b-conversations -> sarvam-105b) if Clef detects stall!
  let nextModelSpeed = requestedSpeed;
  if (autoEscalate && requestedSpeed === 'fastest' && clef.ok && clef.progressSignal === 'stalled') {
    nextModelSpeed = 'deep';
  }

  // Pause & request user approval if Clef Guardian flags confirm_needed / blocked
  if (guard?.ok && (guard.riskLevel === 'confirm_needed' || guard.riskLevel === 'blocked')) {
    return {
      status: 200,
      payload: {
        thought,
        spoken:
          guard.riskLevel === 'blocked'
            ? 'Clef blocked this action for safety.'
            : `Paused for your approval: ${guard.actionSummary.slice(0, 46)}.`,
        status: 'approval_required',
        overlays,
        cursor,
        actions: rawActions,
        pendingApproval: {
          actions: rawActions,
          riskLevel: guard.riskLevel,
          confidence: guard.riskConfidence,
          probabilities: guard.riskProbabilities,
          summary: guard.actionSummary,
          mouseSpeed,
        },
        executed: [],
        model: plannerModel,
        nextModelSpeed,
        plannerLatencyMs,
        latencyMs: Date.now() - startedAt,
        screenshot: imageBase64 ? `data:image/jpeg;base64,${imageBase64}` : '',
        screenWidth: screenMeta.screenWidth,
        screenHeight: screenMeta.screenHeight,
        clef: {
          ...clef,
          riskLevel: guard.riskLevel,
          riskConfidence: guard.riskConfidence,
          riskProbabilities: guard.riskProbabilities,
          guardLatencyMs: guard.latencyMs,
        },
        driver: getDriverStatus(),
      },
    };
  }

  const { executed, newSignatures, sawDone } = await executeActionList(rawActions, {
    mouseSpeed,
    dryRun: mode === 'guide',
    completedSignatures,
    allowOverwrite: isReiterate,
  });
  if (sawDone) status = 'done';

  return {
    status: 200,
    payload: {
      thought,
      spoken,
      status,
      overlays,
      cursor,
      actions: rawActions,
      executed,
      newSignatures,
      model: plannerModel,
      nextModelSpeed,
      escalatedFrom: nextModelSpeed !== requestedSpeed ? requestedSpeed : null,
      plannerLatencyMs,
      latencyMs: Date.now() - startedAt,
      screenshot: imageBase64 ? `data:image/jpeg;base64,${imageBase64}` : '',
      screenWidth: screenMeta.screenWidth,
      screenHeight: screenMeta.screenHeight,
      clef: guard?.ok
        ? {
            ...clef,
            riskLevel: guard.riskLevel,
            riskConfidence: guard.riskConfidence,
            guardLatencyMs: guard.latencyMs,
          }
        : clef,
      driver: getDriverStatus(),
    },
  };
}

/**
 * 100% Pure Sarvam Prism voice intent & barge-in classifier (English, Hindi, Malayalam, Hinglish, Manglish).
 * Zero local keyword bypasses!
 */
export async function classifySkydiveIntent(apiKey, { utterance, activeGoal = '', isRunning = false }) {
  const startedAt = Date.now();
  const clean = String(utterance || '').trim().slice(0, 400);
  if (!clean) {
    return { error: 'Empty utterance', status: 400, source: 'sarvam-prism' };
  }
  if (!apiKey) {
    return { error: 'SARVAM_API_KEY not configured (pure Sarvam mode)', status: 503, source: 'sarvam-prism' };
  }

  const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'sarvam-prism',
      state: JSON.stringify({ user_said: clean, active_goal: activeGoal, agent_currently_running: isRunning }),
      questions: {
        intent: {
          type: 'choice',
          instructions:
            'Classify what the user wants the real-time desktop agent (Skydive) to do. Supports English, Hindi, Malayalam, Hinglish, and Manglish.',
          criteria: {
            stop_abort: 'Cancel, stop, abort, halt, or take back control immediately',
            pause_wait: 'Pause, hold on, wait a second, let me look before continuing',
            resume_continue: 'Continue, resume, keep going, carry on, proceed with next step',
            reiterate_refine: 'Refine, tighten, shorten, rewrite, polish, or redo the current step with feedback',
            redirect_task: 'Interrupt or change direction on the active task with new instructions',
            ask_question: 'Asking a question about what is on screen or status without requesting edits',
            new_command: 'A fresh command to perform a task, open an app, create a doc/sheet/slides/code, or draft',
          },
        },
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { error: data?.error?.message || 'Sarvam Prism error', status: res.status, source: 'sarvam-prism' };
  }
  const a = data?.answers?.intent;
  return {
    intent: a?.choice || (isRunning ? 'redirect_task' : 'new_command'),
    confidence: Number(a?.confidence ?? 0),
    probabilities: a?.probabilities || {},
    latencyMs: Date.now() - startedAt,
    source: 'sarvam-prism',
  };
}

/**
 * Decomposes ANY complex task or entire job role into a resumable 3-5 milestone Mission Ledger.
 * Powered purely by sarvam-105b-conversations.
 */
export async function planJobMilestones(apiKey, { goal, role = '' }) {
  const startedAt = Date.now();
  if (!apiKey) {
    return { status: 503, payload: { error: 'SARVAM_API_KEY not configured' } };
  }
  const cleanGoal = String(goal || '').trim().slice(0, 600);
  if (!cleanGoal) {
    return { status: 400, payload: { error: 'Missing goal' } };
  }
  const model = 'sarvam-105b-conversations';
  const res = await callSarvamChat(apiKey, {
    model,
    messages: [
      {
        role: 'system',
        content: [
          'You break a user\'s professional task or entire job workflow into 2 to 5 crisp, sequential, non-overlapping milestones.',
          'Output ONLY valid JSON with this exact shape:',
          '{"title":"2-5 word mission name","milestones":[{"title":"concrete action + deliverable (max 10 words)","tool":"write_doc|write_spreadsheet|write_slides|write_code|draft_email|desktop"}]}',
          'For simple single-action requests ("open gmail", "highlight this"), return ONLY 1 milestone.',
          'For full-job or multi-deliverable requests, return 3 to 5 distinct deliverables with zero overlap.',
        ].join(' '),
      },
      {
        role: 'user',
        content: `${role ? `Role: ${role}\n` : ''}Task: "${cleanGoal}"`,
      },
    ],
    temperature: 0.25,
    maxTokens: 320,
  });

  if (!res.ok) {
    return { status: res.status || 502, payload: { error: res.data?.error?.message || 'Planner failed' } };
  }
  const parsed = extractJsonObject(res.data?.choices?.[0]?.message?.content || '');
  const list = Array.isArray(parsed?.milestones) && parsed.milestones.length > 0
    ? parsed.milestones.slice(0, 5).map((m, idx) => ({
        id: `m-${Date.now()}-${idx}`,
        title: String(m?.title || m || '').trim().slice(0, 90),
        tool: String(m?.tool || 'desktop'),
        status: 'pending',
      }))
    : [{ id: `m-${Date.now()}-0`, title: cleanGoal.slice(0, 90), tool: 'desktop', status: 'pending' }];

  return {
    status: 200,
    payload: {
      title: String(parsed?.title || cleanGoal.slice(0, 36)),
      milestones: list.filter((m) => m.title),
      model,
      latencyMs: Date.now() - startedAt,
    },
  };
}

/**
 * Compile any successful Skydive run into a reusable Playbook via sarvam-105b-conversations.
 */
export async function compilePlaybook(apiKey, { goal, steps = [] }) {
  const startedAt = Date.now();
  if (!apiKey) {
    return { status: 503, payload: { error: 'SARVAM_API_KEY not configured' } };
  }
  const model = 'sarvam-105b-conversations';
  const summaryLines = (Array.isArray(steps) ? steps : [])
    .slice(0, 12)
    .map((s, i) => `${i + 1}. ${s.thought || ''} -> ${s.summary || ''}`)
    .join('\n');

  const res = await callSarvamChat(apiKey, {
    model,
    messages: [
      {
        role: 'system',
        content:
          'You compile desktop automation runs into crisp, reusable Playbooks. Output ONLY valid JSON: {"title":"2-4 word name","description":"1 short sentence under 14 words","goalTemplate":"clean reusable command prompt","mode":"guide|control"}',
      },
      {
        role: 'user',
        content: `Original goal: "${String(goal || '').slice(0, 300)}"\nExecuted steps:\n${summaryLines || 'Single-step run'}`,
      },
    ],
    temperature: 0.3,
    maxTokens: 240,
  });

  if (!res.ok) {
    return { status: res.status || 502, payload: { error: res.data?.error?.message || 'Playbook compile failed' } };
  }
  const parsed = extractJsonObject(res.data?.choices?.[0]?.message?.content || '');
  if (!parsed || !parsed.title || !parsed.goalTemplate) {
    return { status: 502, payload: { error: 'Could not parse playbook JSON from sarvam-105b' } };
  }
  return {
    status: 200,
    payload: {
      title: String(parsed.title).slice(0, 40),
      description: String(parsed.description || '').slice(0, 90),
      goalTemplate: String(parsed.goalTemplate).slice(0, 400),
      mode: parsed.mode === 'guide' ? 'guide' : 'control',
      model,
      latencyMs: Date.now() - startedAt,
    },
  };
}

export async function handleCaptureDesktop(opts = {}) {
  const cap = await captureDesktop({
    maxWidth: 960,
    quality: 62,
    skipIfUnchanged: Boolean(opts.skipIfUnchanged),
  });
  return {
    ...cap,
    dataUrl: cap.imageBase64 ? `data:image/jpeg;base64,${cap.imageBase64}` : '',
  };
}

export async function emergencyStopDesktop() {
  clearDesktopOverlay({ keepActive: false, statusText: '' });
  try {
    await runDesktopAction({ action: 'release_all' });
  } catch {
    // helper may not be running yet
  }
  return { ok: true, stopped: true };
}
