/**
 * Shared Sarvam AI proxy handlers used by both Vite dev server and server/index.mjs.
 * Powers 4 live Sarvam APIs for KILI · DROP:
 *  1. Sarvam 105B-conversations (/api/plan, /api/coach)
 *  2. Sarvam Prism (/api/prism) — Decisions API with calibrated probabilities
 *  3. Bulbul v3 (/api/tts) — Indian-language voice coach
 *  4. Saaras v4 (/api/stt) — Hands-free voice recognition
 */

import {
  executeDraftEmail,
  executeOpenApp,
  executeOpenUrl,
  executeSearchWeb,
  executeWriteCode,
  listWorkspaceFiles,
} from './agentActions.mjs';
import {
  clearDesktopOverlay,
  getDriverStatus,
  pushDesktopOverlay,
  runDesktopAction,
  setOverlayStatus,
} from './desktopDriver.mjs';
import {
  classifySkydiveIntent,
  compilePlaybook,
  emergencyStopDesktop,
  executeActionList,
  handleCaptureDesktop,
  planJobMilestones,
  runSkydiveStep,
  SARVAM_PLANNER_PRESETS,
} from './skydiveEngine.mjs';
import { getAuthUser, getTenantId, handleAuthRequest } from './auth.mjs';
import { handleBusinessAnalyze } from './businessApi.mjs';
import { launchDebugChrome } from './cdpDriver.mjs';
import { buildCompanyTenantId, handleCompaniesRequest, resolveCompanyId } from './companies.mjs';
import { getStorageMode, handleDbRequest } from './db.mjs';
import { handleJarvisRequest } from './jarvisApi.mjs';
import { handlePulseScan } from './pulseApi.mjs';
import { checkAndConsumeSarvamQuota, getTrialStatus, getUserQuota } from './quota.mjs';
import { getHybridStatus, runHybridSkydiveStep } from './skydiveV2.mjs';
import { handleDictate, handleDocAiParse, handleTranslate } from './sarvamExtras.mjs';
import { handleTandemStream } from './tandemEngine.mjs';
import { JOB_ROLE_PACKS, listRecentWorkspaceFiles, readWorkspaceFull } from './jobActions.mjs';
import { clearMemory, forgetFact, getMemoryContext, rememberFact } from './memoryStore.mjs';
import { clearAuditLog, getAuditLog } from './safetyNet.mjs';
import { consumeShellApproval, killAllActiveShells } from './shellTools.mjs';
import { getSimliStatus, mintSimliToken } from './simliApi.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

function getApiKey(req) {
  const headerKey = req.headers['x-sarvam-key'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 8) {
    return headerKey.trim();
  }
  return (process.env.SARVAM_API_KEY || '').trim();
}

function getChatModel() {
  const requested = process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations';
  // Prefer the real-time conversational variant so reasoning tokens never starve spoken cues
  return requested === 'sarvam-105b' ? 'sarvam-105b-conversations' : requested;
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readBuffer(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBuffer(req, 512 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf-8'));
}

function cleanSpokenText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  text = text.replace(/^["'`]+|["'`]+$/g, '').trim();
  text = text.replace(/\s+/g, ' ');
  return text;
}

function extractJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```json|```/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const LANGUAGE_LABELS = {
  'en-IN': 'Indian English',
  'hi-IN': 'Hindi (in Devanagari script)',
  'ml-IN': 'Malayalam (in Malayalam script)',
  'ta-IN': 'Tamil (in Tamil script)',
  'te-IN': 'Telugu (in Telugu script)',
  'kn-IN': 'Kannada (in Kannada script)',
  'bn-IN': 'Bengali (in Bengali script)',
  'mr-IN': 'Marathi (in Devanagari script)',
  'gu-IN': 'Gujarati (in Gujarati script)',
  'pa-IN': 'Punjabi (in Gurmukhi script)',
  'od-IN': 'Odia (in Odia script)',
  'en-US': 'Global English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'de-DE': 'German',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pt-BR': 'Portuguese (Brazilian)',
  'ar-SA': 'Arabic',
};

async function callChat(apiKey, payload) {
  let upstream = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'api-subscription-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (upstream.status === 404 || upstream.status === 401) {
    upstream = await fetch(`${SARVAM_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
  }

  const data = await upstream.json().catch(() => ({}));
  return { ok: upstream.ok, status: upstream.status, data };
}

export async function handleHealth(req, res) {
  sendJson(res, 200, {
    ok: true,
    serverOnly: true,
    pureSarvam: true,
    sarvamConfigured: Boolean(getApiKey(req)),
    models: {
      chat: getChatModel(),
      prism: 'sarvam-prism',
      clef: 'clef',
      tts: process.env.SARVAM_TTS_MODEL || 'bulbul:v3',
      stt: process.env.SARVAM_STT_MODEL || 'saaras:v4',
      translate: 'mayura:v1',
      dictate: 'v2/dictate',
      docAi: 'doc-ai/v1',
      vision: SARVAM_PLANNER_PRESETS,
      speakers: ['shubh', 'priya', 'aditya', 'kavya', 'ritu', 'rohan', 'amit', 'neha'],
    },
    simli: getSimliStatus(req),
    desktop: getDriverStatus(),
    storage: getStorageMode(),
    trial: getTrialStatus(),
  });
}

/**
 * Breaks any intimidating/procrastinated task into a crisp 3-checkpoint Skydive Mission.
 */
export async function handlePlan(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const task = String(body.task || '').trim().slice(0, 220);
  const minutes = Math.max(1, Math.min(30, Number(body.minutes) || 5));
  const language = LANGUAGE_LABELS[body.language] ? body.language : 'en-IN';
  const langName = LANGUAGE_LABELS[language];
  const model = getChatModel();

  if (!task) {
    sendJson(res, 400, { error: 'Missing task' });
    return;
  }

  const systemPrompt = [
    'You are Kili, an upbeat, sharp Indian skydive jumpmaster who defeats procrastination.',
    `Write every field strictly in ${langName}.`,
    `Break the user's task into EXACTLY 3 tiny, concrete, immediately actionable checkpoints doable inside ${minutes} minutes.`,
    'Each checkpoint must be 4 to 8 words starting with a physical verb.',
    'Return ONLY valid JSON with this exact shape: {"title":"2-4 word mission title","launchCue":"One energetic spoken sentence under 16 words to jump in.","steps":["step 1","step 2","step 3"]}',
  ].join(' ');

  try {
    const result = await callChat(apiKey, {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Task I am procrastinating on: "${task}". Duration: ${minutes} minutes.` },
      ],
      temperature: 0.45,
      max_tokens: 240,
    });

    if (!result.ok) {
      sendJson(res, result.status, { error: result.data?.error?.message || 'Plan error', fallback: true });
      return;
    }

    const raw = result.data?.choices?.[0]?.message?.content || '';
    const parsed = extractJsonObject(raw);
    if (!parsed || !Array.isArray(parsed.steps) || parsed.steps.length < 3) {
      sendJson(res, 502, { error: 'Could not parse mission JSON', fallback: true });
      return;
    }

    sendJson(res, 200, {
      title: String(parsed.title || task).slice(0, 40),
      launchCue: cleanSpokenText(String(parsed.launchCue || '')),
      steps: parsed.steps.slice(0, 3).map((s) => String(s).trim()).filter(Boolean),
      model,
    });
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : 'Network error', fallback: true });
  }
}

/**
 * Sarvam Prism (Decisions API): classifies what the student says aloud during the drop
 * as procrastination vs genuine blocker vs checkpoint done vs pull chute, with exact probabilities!
 */
export async function handlePrism(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const utterance = String(body.utterance || '').trim().slice(0, 400);
  const task = String(body.task || '').trim().slice(0, 180);
  const currentStep = String(body.currentStep || '').trim().slice(0, 180);
  const altitude = Number.isFinite(body.altitude) ? Math.round(body.altitude) : 5000;

  if (!utterance) {
    sendJson(res, 400, { error: 'Missing utterance' });
    return;
  }

  const state = JSON.stringify({
    mission: task,
    active_checkpoint: currentStep,
    altitude_feet: altitude,
    user_said: utterance,
  });

  const payload = {
    model: 'sarvam-prism',
    state,
    questions: {
      verdict: {
        type: 'choice',
        instructions: 'Classify what the user just said while trying to finish a focused work sprint.',
        criteria: {
          procrastination: 'Excuse, distraction, perfectionism, delaying, checking phone, tweaking tiny details, or wanting to quit early',
          checkpoint_done: 'Reporting they finished or completed the current step or task',
          blocker: 'A genuine concrete obstacle or confusion needing a quick tip to unblock',
          ready_check: 'Asking for encouragement, status, time left, or general chat',
        },
      },
      urgency: {
        type: 'score',
        instructions: 'How firmly should the jumpmaster redirect the user back to the active checkpoint?',
        criteria: ['gentle', 'steady', 'firm', 'urgent'],
      },
    },
  };

  try {
    const upstream = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      sendJson(res, upstream.status, {
        error: data?.error?.message || data?.message || 'Sarvam Prism error',
        fallback: true,
      });
      return;
    }

    const v = data?.answers?.verdict;
    const u = data?.answers?.urgency;
    sendJson(res, 200, {
      verdict: v?.choice || 'ready_check',
      confidence: Number(v?.confidence ?? 0),
      probabilities: v?.probabilities || {},
      urgencyScore: Number(u?.score ?? 0),
      model: 'sarvam-prism',
    });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error calling Sarvam Prism',
      fallback: true,
    });
  }
}

/**
 * Live Jumpmaster coaching line from Sarvam 105B-conversations (sub-second voice tone).
 */
export async function handleCoach(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const language = LANGUAGE_LABELS[body.language] ? body.language : 'en-IN';
  const langName = LANGUAGE_LABELS[language];
  const model = getChatModel();

  // Intelligent Martial Arts / Gym / Self-Defence Coach with persona, memory, delta & framing awareness
  if (body.stanceName || Array.isArray(body.metrics)) {
    const stanceName = String(body.stanceName || 'Gaja Vadivu');
    const moduleId = String(body.moduleId || 'kalaripayattu');
    const coachName = String(body.coachName || 'Kili').trim().slice(0, 28) || 'Kili';
    const coachGender = body.coachGender === 'female' ? 'female' : 'male';
    const coachPersonality = String(body.coachPersonality || 'traditional');
    const score = Number.isFinite(body.score) ? Math.round(body.score) : 0;
    const scoreDelta = Number.isFinite(body.scoreDelta) ? Math.round(body.scoreDelta) : null;
    const trackingMode = body.trackingMode === 'upper_only' ? 'upper_only' : 'full';
    const viewAngle = String(body.viewAngle || 'front');
    const framingIssue = String(body.framingIssue || 'none');
    const missingParts = Array.isArray(body.missingParts) ? body.missingParts : [];
    const trigger =
      body.trigger === 'praise'
        ? 'praise'
        : body.trigger === 'check'
          ? 'check'
          : body.trigger === 'question'
            ? 'question'
            : body.trigger === 'framing'
              ? 'framing'
              : 'error';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 260) : '';
    const metrics = Array.isArray(body.metrics) ? body.metrics.slice(0, 6) : [];
    const worstMetric = body.worstMetric || null;
    const history = Array.isArray(body.history)
      ? body.history
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .slice(-4)
          .map((h) => ({ role: h.role, content: h.content.slice(0, 200) }))
      : [];

    const personaMap = {
      kalaripayattu: 'an authentic, calm Kerala Kalaripayattu Gurukkal guiding breath, spine, and earth root',
      silambam: 'a crisp Tamil Silambam Aasan guiding agile balance, staff-line poise, and grounded footwork',
      gatka: 'a disciplined Punjabi Gatka Ustad guiding centered pentras, shield line, and noble posture',
      gym: 'a clear, encouraging biomechanics strength coach focused on safe joints, depth, and clean leverage',
      defence: 'a calm, empowering women’s self-defence instructor teaching practical balance, boundary, and immediate safety',
    };
    const persona = personaMap[moduleId] || personaMap.kalaripayattu;
    const personalityStyleMap = {
      traditional: 'Speak with calm traditional mastery, grounding cues in breath, spine, and earth.',
      encouraging: 'Speak as a warm, patient mentor—celebrate effort gently and build confidence.',
      strict: 'Speak like a sharp, disciplined coach—brief direct commands, high standards, zero fluff.',
      playful: 'Speak like a witty, upbeat friend—light humor and vivid metaphors while keeping form exact.',
    };
    const styleInstruction = personalityStyleMap[coachPersonality] || personalityStyleMap.traditional;

    const systemPrompt = [
      `You are ${coachName} (${coachGender}), ${persona}, speaking aloud to a student practicing live across the room.`,
      styleInstruction,
      `Reply strictly in ${langName}.`,
      'Biomechanics rule: 180 deg is completely straight; 90 deg is a deep right-angle bend; torso tilt 0 deg is completely upright.',
      'Speak warmly, intelligently, and clearly in 1 to 2 natural short spoken sentences (max 24 words total).',
      'Never output markdown, bullet points, quotes, emojis, JSON, or raw degree symbols/numbers (do not spell out numbers either).',
      'When a camera image is provided, LOOK CLOSELY at the actual photo (shoulders, hand shape, gaze, foot turnout, obstacles, lighting, and posture) and combine what you SEE with the joint-angle telemetry.',
      'Explain WHAT to feel in the body (and briefly WHY when helpful) so any beginner instantly understands.',
      'If scoreDelta is positive (+5 or more), briefly acknowledge their improvement before giving the next micro-adjustment.',
      'If trackingMode is upper_only or missingParts is non-empty, never guess or critique hidden leg angles—coach only visible joints and mention stepping back only if asked or framing.',
    ].join(' ');

    const userPayload = {
      module: moduleId,
      stance: stanceName,
      match_percent: score,
      score_change_since_last_cue: scoreDelta,
      tracking_mode: trackingMode,
      camera_angle: viewAngle,
      framing_issue: framingIssue !== 'none' ? framingIssue : undefined,
      hidden_body_parts: missingParts.length ? missingParts : undefined,
      moment: trigger,
      focus_joint: worstMetric,
      visible_joints: metrics,
      student_question: question || undefined,
    };

    const userPrompt =
      trigger === 'framing'
        ? `Guide the student gently on camera framing right now using this state and what you see: ${JSON.stringify(userPayload)}`
        : trigger === 'question' && question
          ? `The student asks aloud: "${question}". Answer intelligently and concisely using what you see, their live pose data, and conversation history: ${JSON.stringify(userPayload)}`
          : trigger === 'praise'
            ? `Student held ${stanceName} cleanly at ${score}%! Give a vivid, motivating spoken praise celebrating their alignment and inviting the next form. Data: ${JSON.stringify(userPayload)}`
            : `Coach the student on the single highest-impact fix for ${stanceName} (${score}% match). Data: ${JSON.stringify(userPayload)}`;

    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const imageBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const hasImage = imageBase64.length > 200;
    const chosenModel = hasImage
      ? process.env.SARVAM_VISION_COACH_MODEL || 'gemma4'
      : model;

    const userContent = hasImage
      ? [
          { type: 'text', text: userPrompt },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
          },
        ]
      : userPrompt;

    try {
      let result = await callChat(apiKey, {
        model: chosenModel,
        messages: [
          { role: 'system', content: systemPrompt },
          ...history,
          { role: 'user', content: userContent },
        ],
        temperature: 0.45,
        max_tokens: 220,
      });

      // Graceful fallback to text-only sarvam-105b-conversations if vision model ever rejects
      if (!result.ok && hasImage) {
        result = await callChat(apiKey, {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            ...history,
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.45,
          max_tokens: 220,
        });
      }

      if (!result.ok) {
        sendJson(res, result.status, {
          error: result.data?.error?.message || result.data?.message || 'Sarvam chat error',
          fallback: true,
        });
        return;
      }

      const raw = result.data?.choices?.[0]?.message?.content || '';
      const cue = cleanSpokenText(raw);
      if (!cue) {
        sendJson(res, 502, { error: 'Empty coaching response', fallback: true });
        return;
      }

      sendJson(res, 200, {
        cue,
        model: hasImage ? chosenModel : model,
        usedVision: hasImage,
        language,
      });
      return;
    } catch (err) {
      sendJson(res, 502, {
        error: err instanceof Error ? err.message : 'Network error calling Sarvam 105B',
        fallback: true,
      });
      return;
    }
  }

  const task = String(body.task || 'your mission');
  const step = String(body.currentStep || '');
  const altitude = Number.isFinite(body.altitude) ? Math.round(body.altitude) : 5000;
  const trigger = String(body.trigger || 'checkin');
  const utterance = typeof body.utterance === 'string' ? body.utterance.trim().slice(0, 260) : '';
  const prismVerdict = typeof body.prismVerdict === 'string' ? body.prismVerdict : '';
  const prismPct = Number.isFinite(body.prismPct) ? Math.round(body.prismPct) : 0;

  const systemPrompt = [
    'You are Kili, a funny, razor-sharp, supportive Indian skydive jumpmaster (a bird soaring right beside the user during freefall!).',
    `Reply strictly in ${langName}.`,
    'Output EXACTLY ONE punchy natural spoken sentence (max 18 words) that sounds great aloud.',
    'Never use markdown, bullet points, quotes, or emojis.',
    'Keep energy vivid, warm, and action-focused—zero lectures.',
  ].join(' ');

  const context = {
    mission: task,
    active_checkpoint: step,
    altitude_feet: altitude,
    moment: trigger,
    prism_verdict: prismVerdict || undefined,
    prism_confidence_pct: prismPct || undefined,
    user_said: utterance || undefined,
  };

  let userPrompt;
  if (trigger === 'excuse') {
    userPrompt = `Sarvam Prism flagged what the user said as ${prismPct}% procrastination/excuse! Roast it playfully and push them straight back to "${step}". Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'blocker') {
    userPrompt = `User hit a real blocker saying "${utterance}". Give one tiny practical 10-second way to unblock "${step}". Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'checkpoint_done') {
    userPrompt = `User crushed a checkpoint at ${altitude} ft! Celebrate crisply and point them at the next step "${step}". Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'landed') {
    userPrompt = `SAFE LANDING! User completed "${task}" before hitting the ground! Give a jubilant 1-sentence celebration. Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'away') {
    userPrompt = `Desk Focus camera noticed the user drifted away or looked down at ${altitude} ft! Call them back playfully. Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'distracted') {
    userPrompt = `Sarvam Clef vision inspected the user's screen and flagged ${prismPct}% distraction (social media, video, or off-task tab) during "${step}"! Call them out warmly and sharply to switch back right now. Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'stuck_screen') {
    userPrompt = `Sarvam Clef saw a blank/stuck screen during "${step}"! Give one ultra-fast 10-second nudge to type the very first ugly line. Context: ${JSON.stringify(context)}`;
  } else if (trigger === 'question' && utterance) {
    userPrompt = `User asks aloud mid-freefall: "${utterance}". Reply sharply and keep them moving on "${step}". Context: ${JSON.stringify(context)}`;
  } else {
    userPrompt = `Altitude check at ${altitude} ft! Give a crisp 1-sentence nudge to keep pushing "${step}". Context: ${JSON.stringify(context)}`;
  }

  try {
    const result = await callChat(apiKey, {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.55,
      max_tokens: 180,
    });

    if (!result.ok) {
      sendJson(res, result.status, {
        error: result.data?.error?.message || result.data?.message || 'Sarvam chat error',
        fallback: true,
      });
      return;
    }

    const raw = result.data?.choices?.[0]?.message?.content || '';
    const cue = cleanSpokenText(raw);
    if (!cue) {
      sendJson(res, 502, { error: 'Empty coaching response', fallback: true });
      return;
    }

    sendJson(res, 200, { cue, model, language });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error calling Sarvam 105B',
      fallback: true,
    });
  }
}

export async function handleTts(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const text = String(body.text || '').trim().slice(0, 450);
  if (!text) {
    sendJson(res, 400, { error: 'Missing text' });
    return;
  }

  const language = LANGUAGE_LABELS[body.language] ? body.language : 'en-IN';
  const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
  const ALLOWED_SPEAKERS = new Set([
    'shubh', 'aditya', 'rahul', 'rohan', 'amit', 'dev', 'ratan', 'varun', 'manan', 'sumit', 'kabir',
    'aayan', 'ashutosh', 'advait', 'anand', 'tarun', 'sunny', 'mani', 'gokul', 'vijay', 'mohit',
    'rehan', 'soham', 'ritu', 'priya', 'neha', 'pooja', 'simran', 'kavya', 'ishita', 'shreya',
    'roopa', 'tanya', 'shruti', 'suhani', 'kavitha', 'rupali',
  ]);
  const requestedSpeaker = String(body.speaker || process.env.SARVAM_TTS_SPEAKER || 'shubh').toLowerCase().trim();
  const speaker = ALLOWED_SPEAKERS.has(requestedSpeaker) ? requestedSpeaker : 'shubh';

  try {
    const upstream = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        text,
        target_language_code: language,
        model,
        speaker,
        pace: 1.0,
        speech_sample_rate: 24000,
      }),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      sendJson(res, upstream.status, {
        error: data?.error?.message || data?.message || 'Sarvam TTS error',
        fallback: true,
      });
      return;
    }

    const audioBase64 = Array.isArray(data?.audios) ? data.audios[0] : '';
    if (!audioBase64) {
      sendJson(res, 502, { error: 'No audio returned by Bulbul', fallback: true });
      return;
    }

    sendJson(res, 200, { audioBase64, mimeType: 'audio/wav', model, speaker });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error calling Bulbul TTS',
      fallback: true,
    });
  }
}

export async function handleStt(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  const contentType = req.headers['content-type'] || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    sendJson(res, 400, { error: 'Expected multipart/form-data audio upload' });
    return;
  }

  try {
    const bodyBuf = await readBuffer(req, 6 * 1024 * 1024);
    const model = process.env.SARVAM_STT_MODEL || 'saaras:v4';

    const incomingReq = new Request('http://localhost/stt', {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body: bodyBuf,
    });
    const incomingForm = await incomingReq.formData();
    const audioFile = incomingForm.get('file');
    if (!audioFile || typeof audioFile === 'string') {
      sendJson(res, 400, { error: 'Missing audio file field' });
      return;
    }

    const outForm = new FormData();
    outForm.append('file', audioFile, audioFile.name || 'command.wav');
    outForm.append('model', model);
    outForm.append('mode', String(incomingForm.get('mode') || 'codemix'));
    const lang = incomingForm.get('language_code');
    if (typeof lang === 'string' && lang.trim()) {
      outForm.append('language_code', lang.trim());
    }

    const upstream = await fetch(`${SARVAM_BASE}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey },
      body: outForm,
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      sendJson(res, upstream.status, {
        error: data?.error?.message || data?.message || 'Sarvam STT error',
        fallback: true,
      });
      return;
    }

    sendJson(res, 200, {
      transcript: data?.transcript || '',
      languageCode: data?.language_code || '',
      model,
    });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error calling Saaras STT',
      fallback: true,
    });
  }
}

/**
 * Sarvam Clef (27B multimodal Decisions API): inspects a single tiny downscaled screen snapshot
 * (sent ONLY when local pixel-diff detects change) and returns calibrated probabilities for
 * on_task vs distracted vs blank_stuck + whether the active checkpoint appears done.
 */
export async function handleScreen(req, res) {
  const apiKey = getApiKey(req);
  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const imageBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const task = String(body.task || '').trim().slice(0, 180);
  const currentStep = String(body.currentStep || '').trim().slice(0, 180);

  if (!imageBase64 || imageBase64.length < 64) {
    sendJson(res, 400, { error: 'Missing screen image snapshot' });
    return;
  }

  const state = JSON.stringify({
    mission: task,
    active_checkpoint: currentStep,
    instruction: 'Judge whether the user screen shows progress on the mission or a distraction.',
  });

  const payload = {
    model: 'clef',
    state,
    images: [`data:image/jpeg;base64,${imageBase64}`],
    questions: {
      focus_state: {
        type: 'choice',
        instructions: 'What is happening on the user screen relative to their mission?',
        criteria: {
          on_task: 'Editor, slides, document, terminal, email, notes, study material, or app directly related to the mission',
          distracted: 'Social media, YouTube entertainment, Reels, Reddit, news feeds, shopping, memes, games, or unrelated chat',
          blank_stuck: 'Empty desktop, blank tab, loading screen, or empty canvas with little progress',
        },
      },
      step_progress: {
        type: 'noul',
        instructions: 'Does the screen appear to show real content or progress toward completing the active checkpoint?',
      },
    },
  };

  try {
    const upstream = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      sendJson(res, upstream.status, {
        error: data?.error?.message || data?.message || 'Sarvam Clef error',
        fallback: true,
      });
      return;
    }

    const f = data?.answers?.focus_state;
    const p = data?.answers?.step_progress;
    sendJson(res, 200, {
      status: f?.choice || 'on_task',
      confidence: Number(f?.confidence ?? 0),
      probabilities: f?.probabilities || {},
      hasProgress: p?.noul === 'yes' || (Number(p?.probabilities?.yes ?? 0) >= 0.6),
      model: 'clef',
    });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error calling Sarvam Clef',
      fallback: true,
    });
  }
}

/**
 * Agentic Tool Router (Sarvam 105B-conversations -> real safe local Windows actions!).
 * Actually opens mail/apps/URLs, searches web, drafts emails in Gmail, or writes & opens code files.
 */
export async function handleAgent(req, res) {
  const apiKey = getApiKey(req);
  let body;
  try {
    body = await readJson(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload' });
    return;
  }

  const instruction = String(body.instruction || '').trim().slice(0, 500);
  const language = LANGUAGE_LABELS[body.language] ? body.language : 'en-IN';
  const langName = LANGUAGE_LABELS[language];

  if (!instruction) {
    sendJson(res, 400, { error: 'Missing instruction' });
    return;
  }

  // Ultra-fast zero-latency keyword shortcut for common instant commands ("open mail", "open vscode", etc.)
  const lower = instruction.toLowerCase();
  const quickAppMatch = lower.match(/^(?:open|launch|start|go to)\s+(mail|gmail|calendar|docs|sheets|slides|drive|github|youtube|notion|figma|chatgpt|sarvam|vscode|vs code|notepad|calculator|calc|explorer)\b/);
  if (quickAppMatch) {
    const normalized = quickAppMatch[1] === 'vs code' ? 'vscode' : quickAppMatch[1] === 'calc' ? 'calculator' : quickAppMatch[1];
    const execResult = await executeOpenApp(normalized);
    sendJson(res, 200, {
      ok: execResult.ok,
      action: execResult.action || 'open_app',
      spoken: execResult.ok ? `Done — ${execResult.summary.toLowerCase()} for you.` : execResult.summary,
      result: execResult,
      model: 'instant-router',
    });
    return;
  }

  if (!apiKey) {
    sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
    return;
  }

  const model = getChatModel();
  const systemPrompt = [
    'You are Kili, a fast autonomous desktop AI agent that EXECUTES tasks for the user right on their computer.',
    'Choose EXACTLY ONE tool and output ONLY a single raw JSON object (no markdown, no explanation):',
    '1. {"action":"open_app","app":"mail|gmail|calendar|docs|sheets|slides|drive|github|youtube|notion|figma|chatgpt|sarvam|vscode|notepad|calculator|explorer","spoken":"short confirmation"}',
    '2. {"action":"open_url","url":"https://...","spoken":"short confirmation"}',
    '3. {"action":"search_web","query":"search terms","spoken":"short confirmation"}',
    '4. {"action":"draft_email","to":"email@example.com or empty","subject":"...","body":"...","spoken":"short confirmation"}',
    '5. {"action":"write_code","filename":"clean_name.html or .py or .js or .md","content":"complete working file contents","openInBrowser":true,"spoken":"short confirmation"}',
    '6. {"action":"none","spoken":"short direct reply if no computer action was requested"}',
    `Write the "spoken" confirmation strictly in ${langName} (max 14 words).`,
    'When asked to code or build a widget/app/page, ALWAYS prefer a single self-contained, polished .html file with inline CSS & JS so it opens immediately in the browser!',
    'Never refuse harmless coding, email drafting, web search, or opening apps.',
  ].join('\n');

  try {
    const result = await callChat(apiKey, {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `User command: "${instruction}"` },
      ],
      temperature: 0.25,
      max_tokens: 1800,
    });

    if (!result.ok) {
      sendJson(res, result.status, { error: result.data?.error?.message || 'Agent error', fallback: true });
      return;
    }

    const raw = result.data?.choices?.[0]?.message?.content || '';
    const plan = extractJsonObject(raw);
    if (!plan || !plan.action) {
      sendJson(res, 200, {
        ok: true,
        action: 'none',
        spoken: cleanSpokenText(raw) || 'Tell me what to open, draft, search, or build.',
        result: null,
        model,
      });
      return;
    }

    let execResult = null;
    if (plan.action === 'open_app') {
      execResult = await executeOpenApp(plan.app);
    } else if (plan.action === 'open_url') {
      execResult = await executeOpenUrl(plan.url);
    } else if (plan.action === 'search_web') {
      execResult = await executeSearchWeb(plan.query);
    } else if (plan.action === 'draft_email') {
      execResult = await executeDraftEmail({
        to: plan.to,
        subject: plan.subject,
        body: plan.body,
      });
    } else if (plan.action === 'write_code') {
      execResult = await executeWriteCode({
        filename: plan.filename,
        content: plan.content,
        openInBrowser: plan.openInBrowser !== false,
      });
    }

    sendJson(res, 200, {
      ok: execResult ? execResult.ok : true,
      action: plan.action,
      spoken: cleanSpokenText(plan.spoken || execResult?.summary || 'Done.'),
      result: execResult,
      model,
    });
  } catch (err) {
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Network error executing agent action',
      fallback: true,
    });
  }
}

export async function dispatchApi(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  // Never intercept non-API routes (SPA HTML, assets, SVG logo, manifest)
  if (!url.pathname.startsWith('/api/')) {
    return false;
  }
  if (url.pathname === '/api/health' && req.method === 'GET') {
    await handleHealth(req, res);
    return true;
  }
  if (url.pathname.startsWith('/api/auth/')) {
    return handleAuthRequest(req, res, url, readJson, sendJson);
  }
  if (url.pathname === '/api/simli-token' && req.method === 'POST') {
    // Simli is 100% BYOK — strictly uses user's x-simli-key header
    try {
      const body = await readJson(req);
      const out = await mintSimliToken({ req, body });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Simli token error' });
    }
    return true;
  }

  // Require login for the entire application & API
  const authUser = getAuthUser(req);
  if (!authUser) {
    sendJson(res, 401, { error: 'Please sign in to use kili.', needsAuth: true });
    return true;
  }

  if (url.pathname === '/api/quota' && req.method === 'GET') {
    sendJson(res, 200, await getUserQuota(authUser.id));
    return true;
  }

  if (url.pathname.startsWith('/api/companies')) {
    return handleCompaniesRequest(req, res, url, authUser.id, readJson, sendJson);
  }

  const scopedTenantId = buildCompanyTenantId(authUser.id, resolveCompanyId(req));

  // Enforce 10-day free Sarvam window + daily cap (bypassed automatically if user supplies x-sarvam-key)
  const meteredPaths = new Set([
    '/api/pulse/scan',
    '/api/business/analyze',
    '/api/jarvis',
    '/api/agent',
    '/api/plan',
    '/api/prism',
    '/api/screen',
    '/api/coach',
    '/api/skydive/step',
    '/api/skydive/hybrid-step',
    '/api/skydive/tandem',
    '/api/translate',
    '/api/dictate',
    '/api/doc-ai/parse',
  ]);
  if (meteredPaths.has(url.pathname) && req.method === 'POST') {
    const gate = await checkAndConsumeSarvamQuota({ req, userId: authUser.id, weight: 1 });
    if (!gate.allowed) {
      sendJson(res, gate.status, { error: gate.error, needsByok: true, quota: gate.quota });
      return true;
    }
  } else if ((url.pathname === '/api/tts' || url.pathname === '/api/stt') && req.method === 'POST') {
    const hasOwnKey = typeof req.headers['x-sarvam-key'] === 'string' && req.headers['x-sarvam-key'].trim().length > 8;
    if (!hasOwnKey && !getTrialStatus().active) {
      sendJson(res, 402, {
        error: 'The 10-day free Sarvam launch window has ended. Add your own Sarvam API key in Settings.',
        needsByok: true,
      });
      return true;
    }
  }

  if (url.pathname === '/api/workspace' && req.method === 'GET') {
    sendJson(res, 200, { files: listWorkspaceFiles() });
    return true;
  }
  if (url.pathname === '/api/agent' && req.method === 'POST') {
    await handleAgent(req, res);
    return true;
  }
  if (url.pathname === '/api/business/analyze' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured — paste it in Studio or .env.' });
      return true;
    }
    try {
      const body = await readJson(req);
      const out = await handleBusinessAnalyze({ apiKey, body });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Business analyze error' });
    }
    return true;
  }
  if (url.pathname.startsWith('/api/db/')) {
    return handleDbRequest(req, res, url, readJson, sendJson, scopedTenantId);
  }
  if (url.pathname === '/api/pulse/scan' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured — paste it in Studio or .env.' });
      return true;
    }
    try {
      const body = await readJson(req);
      const out = await handlePulseScan({ apiKey, body, tenantId: scopedTenantId });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Pulse scan error' });
    }
    return true;
  }
  if (url.pathname === '/api/jarvis/memory' && req.method === 'GET') {
    sendJson(res, 200, getMemoryContext());
    return true;
  }
  if (url.pathname === '/api/jarvis/memory' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      sendJson(res, 200, rememberFact(body.fact));
    } catch {
      sendJson(res, 400, { ok: false });
    }
    return true;
  }
  if (url.pathname === '/api/jarvis/memory' && req.method === 'DELETE') {
    const id = url.searchParams.get('id');
    sendJson(res, 200, id ? forgetFact(id) : clearMemory());
    return true;
  }
  if (url.pathname === '/api/jarvis/audit' && req.method === 'GET') {
    sendJson(res, 200, { entries: getAuditLog(40) });
    return true;
  }
  if (url.pathname === '/api/jarvis/audit' && req.method === 'DELETE') {
    clearAuditLog();
    sendJson(res, 200, { ok: true });
    return true;
  }
  if (url.pathname === '/api/jarvis/stop' && req.method === 'POST') {
    const shell = killAllActiveShells();
    const desktop = await emergencyStopDesktop().catch(() => ({ ok: false }));
    sendJson(res, 200, { ok: true, shell, desktop });
    return true;
  }
  if (url.pathname === '/api/jarvis/approve' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      const out = await consumeShellApproval(String(body.approvalId || ''), Boolean(body.approved));
      sendJson(res, out.ok || out.skipped ? 200 : 400, out);
    } catch (err) {
      sendJson(res, 500, { ok: false, summary: err instanceof Error ? err.message : 'Approval error' });
    }
    return true;
  }
  if (url.pathname === '/api/jarvis' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
      return true;
    }
    try {
      const body = await readJson(req);
      const out = await handleJarvisRequest({ apiKey, body });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Jarvis error', fallback: true });
    }
    return true;
  }
  if (url.pathname === '/api/plan' && req.method === 'POST') {
    await handlePlan(req, res);
    return true;
  }
  if (url.pathname === '/api/prism' && req.method === 'POST') {
    await handlePrism(req, res);
    return true;
  }
  if (url.pathname === '/api/screen' && req.method === 'POST') {
    await handleScreen(req, res);
    return true;
  }
  if (url.pathname === '/api/coach' && req.method === 'POST') {
    await handleCoach(req, res);
    return true;
  }
  if (url.pathname === '/api/tts' && req.method === 'POST') {
    await handleTts(req, res);
    return true;
  }
  if (url.pathname === '/api/stt' && req.method === 'POST') {
    await handleStt(req, res);
    return true;
  }
  if (url.pathname === '/api/translate' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured' });
      return true;
    }
    try {
      const body = await readJson(req);
      const out = await handleTranslate({ apiKey, body });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Translate error' });
    }
    return true;
  }
  if (url.pathname === '/api/dictate' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
      return true;
    }
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      sendJson(res, 400, { error: 'Expected multipart/form-data audio upload' });
      return true;
    }
    try {
      const bodyBuf = await readBuffer(req, 6 * 1024 * 1024);
      const out = await handleDictate({ apiKey, contentType, bodyBuf });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Dictate error', fallback: true });
    }
    return true;
  }
  if (url.pathname === '/api/doc-ai/parse' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured' });
      return true;
    }
    const contentType = req.headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      sendJson(res, 400, { error: 'Expected multipart/form-data document upload' });
      return true;
    }
    try {
      const bodyBuf = await readBuffer(req, 10 * 1024 * 1024);
      const out = await handleDocAiParse({ apiKey, contentType, bodyBuf });
      sendJson(res, out.status, out.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Document AI error' });
    }
    return true;
  }
  // === OpenAI Skydive v2 Hybrid Endpoints (CDP + Win32 UIA + Batched Macro) ===
  if (url.pathname === '/api/skydive/cdp/status' && req.method === 'GET') {
    sendJson(res, 200, await getHybridStatus());
    return true;
  }
  if (url.pathname === '/api/skydive/cdp/launch' && req.method === 'POST') {
    const body = await readJson(req).catch(() => ({}));
    sendJson(res, 200, await launchDebugChrome(String(body.url || 'https://mail.google.com')));
    return true;
  }
  if (url.pathname === '/api/skydive/tandem' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
      return true;
    }
    try {
      const body = await readJson(req);
      await handleTandemStream({ req, res, apiKey, body });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 502, { error: err instanceof Error ? err.message : 'Tandem SSE failed' });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
    return true;
  }
  if (url.pathname === '/api/skydive/hybrid-step' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
      return true;
    }
    try {
      const body = await readJson(req);
      const result = await runHybridSkydiveStep({ apiKey, body });
      sendJson(res, result.status, result.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Hybrid Skydive failed' });
    }
    return true;
  }
  // === OpenAI Skydive Replica Endpoints ===
  if (url.pathname === '/api/skydive/capture' && req.method === 'POST') {
    try {
      const body = await readJson(req).catch(() => ({}));
      const cap = await handleCaptureDesktop({ skipIfUnchanged: Boolean(body?.skipIfUnchanged) });
      sendJson(res, cap.ok ? 200 : 500, cap);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Capture failed' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/step' && req.method === 'POST') {
    const apiKey = getApiKey(req);
    if (!apiKey) {
      sendJson(res, 503, { error: 'SARVAM_API_KEY not configured', fallback: true });
      return true;
    }
    try {
      const body = await readJson(req);
      const result = await runSkydiveStep(apiKey, body);
      sendJson(res, result.status, result.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Skydive step failed' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/intent' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      const result = await classifySkydiveIntent(getApiKey(req), body);
      sendJson(res, result.status || 200, result);
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Intent error' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/execute-approved' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      const actions = Array.isArray(body.actions) ? body.actions : [];
      const mouseSpeed = ['slow', 'normal', 'fast'].includes(body.mouseSpeed) ? body.mouseSpeed : 'normal';
      const out = await executeActionList(actions, { mouseSpeed, dryRun: false });
      sendJson(res, 200, { ok: true, ...out });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Approved execution failed' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/plan-job' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      const result = await planJobMilestones(getApiKey(req), body);
      sendJson(res, result.status, result.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Job plan error' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/jobs' && req.method === 'GET') {
    sendJson(res, 200, { roles: JOB_ROLE_PACKS, files: listRecentWorkspaceFiles(16) });
    return true;
  }
  if (url.pathname === '/api/workspace/file' && req.method === 'GET') {
    const name = url.searchParams.get('name') || '';
    const file = readWorkspaceFull(name);
    if (!file) {
      sendJson(res, 404, { error: 'Workspace file not found' });
      return true;
    }
    sendJson(res, 200, file);
    return true;
  }
  if (url.pathname === '/api/skydive/playbook/compile' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      const result = await compilePlaybook(getApiKey(req), body);
      sendJson(res, result.status, result.payload);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Playbook compile error' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/overlay' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      if (body.clear) {
        clearDesktopOverlay({ keepActive: Boolean(body.active), statusText: body.statusText || '' });
        sendJson(res, 200, { ok: true, cleared: true });
      } else if (body.statusOnly) {
        setOverlayStatus({ active: Boolean(body.active), statusText: body.statusText || '' });
        sendJson(res, 200, { ok: true });
      } else {
        const ok = pushDesktopOverlay({
          overlays: body.overlays || [],
          cursor: body.cursor || null,
          statusText: body.statusText || '',
          active: body.active !== false,
          ttlSeconds: body.ttlSeconds || 6,
        });
        sendJson(res, 200, { ok });
      }
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Overlay error' });
    }
    return true;
  }
  if (url.pathname === '/api/skydive/action' && req.method === 'POST') {
    try {
      const body = await readJson(req);
      if (body.action === 'stop') {
        sendJson(res, 200, await emergencyStopDesktop());
      } else {
        const result = await runDesktopAction(body);
        sendJson(res, result.ok ? 200 : 400, result);
      }
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Action error' });
    }
    return true;
  }
  return false;
}
