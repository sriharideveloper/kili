/**
 * General-Purpose Autonomous Windows ReAct Agent: POST /api/jarvis
 * NO hardcoded rules. NO example-specific prompt crutches.
 *
 * Uses frontier reasoning models on Sarvam:
 *  - auto (default): glm5.3-flash (~2-3s smart reasoning), auto-escalates to deepseekv4.1-flash-1214 for complex tasks
 *  - deep:           deepseekv4.1-flash-1214 (deep chain-of-thought reasoning)
 *  - fast:           sarvam-105b-conversations (<1s quick banter)
 *  - vision step:    gemma4 (reads live screen snapshots honestly before reasoning)
 *
 * Universal primitives (up to 6 chained autonomous steps per message):
 *  - run_shell:            ANY PowerShell command (safe read-only auto-runs; mutating pauses with an Approval Card; catastrophic/secrets hard-blocked)
 *  - write_code / run_code / read_workspace_file / list_workspace_files
 *  - web_search / fetch_url
 *  - open_app / open_url / open_in_ide / draft_email / search_web / draw_in_paint
 *  - delegate_desktop:     hands arbitrary GUI tasks to Open Skydive (Clef 27B + Win32 pointer)
 *  - park_thought / set_anchor / anchor_done (ADHD focus memory)
 */
import {
  detectInstalledTools,
  executeDraftEmail,
  executeDrawInPaint,
  executeOpenApp,
  executeOpenInIde,
  executeOpenUrl,
  executeRunCode,
  executeSearchWeb,
  executeWriteCode,
  listWorkspaceFiles,
} from './agentActions.mjs';
import { captureDesktop } from './desktopDriver.mjs';
import { appendTurn, getMemoryContext, rememberFact } from './memoryStore.mjs';
import { recordAudit } from './safetyNet.mjs';
import {
  classifyShellCommand,
  inspectEnvironmentSummary,
  queueShellApproval,
  runPowerShell,
} from './shellTools.mjs';
import {
  runFetchUrl,
  runListWorkspaceSummary,
  runLiveWebSearch,
  runReadWorkspaceFile,
} from './webTools.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

const LANG_LABEL = {
  'en-IN': 'natural Indian English (crisp, youthful, warm; light Hinglish only when natural)',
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
  'en-US': 'clear, crisp global English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'de-DE': 'German',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pt-BR': 'Brazilian Portuguese',
  'ar-SA': 'Arabic',
};

const PERSONALITY_TONE = {
  warm: 'warm, sharp, supportive thinking partner — empathetic, honest, never patronizing, zero fluff.',
  hype: 'witty, energetic, intellectually sharp co-pilot — keeps momentum high without sugar-coating reality.',
  calm: 'calm, crisp, grounded strategist — quiet clarity, practical next step.',
  sharp: 'sleek Jarvis chief-of-staff — direct, skeptical of hype, thinks 2 steps ahead, gets things done cleanly.',
};

const MODEL_PROFILES = {
  auto: 'glm5.3-flash',
  deep: 'deepseekv4.1-flash-1214',
  fast: 'sarvam-105b-conversations',
};

function truncateAtSentenceOrWord(text, maxChars = 280) {
  const s = String(text || '').trim();
  if (s.length <= maxChars) return s;
  const cut = s.slice(0, maxChars);
  const lastSentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastSentence > maxChars * 0.45) return cut.slice(0, lastSentence + 1).trim();
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim() + '…';
}

function cleanText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s !== -1 && e > s) {
    try {
      return JSON.parse(cleaned.slice(s, e + 1));
    } catch {
      // fall through to salvage
    }
  }
  // Salvage truncated JSON replies so raw `{"type":"final"...` is NEVER spoken or displayed!
  if (cleaned.includes('"spoken"') || cleaned.includes('"answer"')) {
    const grab = (field) => {
      const re = new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)`);
      const m = cleaned.match(re);
      if (!m) return '';
      return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
    };
    const spoken = grab('spoken');
    const answer = grab('answer') || spoken;
    if (spoken || answer) {
      return {
        type: 'final',
        mood: grab('mood') || 'warm',
        spoken: spoken || answer.slice(0, 220),
        answer,
        action: { kind: 'none' },
        _salvaged: true,
      };
    }
  }
  return null;
}

async function classifyIntentWithPrism(apiKey, text, activeAnchor) {
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'sarvam-prism',
        state: JSON.stringify({ active_focus_task: activeAnchor || 'none', user_said: text }),
        questions: {
          intent: {
            type: 'choice',
            instructions: 'Classify the intent for a general-purpose AI desktop agent and thinking partner.',
            criteria: {
              deep_reasoning: 'Analysis, trade-offs, planning, research, debugging, system automation, or multi-step problem-solving',
              execute_action: 'Performing any concrete action on the computer, browser, files, apps, or code',
              tangent_park: 'Unrelated side-thought or errand popping up mid-task that should be parked for later',
              overwhelmed: 'Feeling stuck, anxious, procrastinating, or unable to start',
              anchor_done: 'Reporting completion of the active task',
              chat: 'Short greeting or light conversation',
            },
          },
          needs_deep_model: {
            type: 'noul',
            instructions: 'Does this request require careful multi-step reasoning, system inspection, or tool composition?',
          },
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const ans = data?.answers?.intent;
    const deep = data?.answers?.needs_deep_model;
    return ans
      ? {
          intent: ans.choice || 'chat',
          confidence: Number(ans.confidence ?? 0),
          probabilities: ans.probabilities || {},
          needsDeep: deep?.noul === 'yes' || Number(deep?.probabilities?.yes ?? 0) >= 0.55,
        }
      : null;
  } catch {
    return null;
  }
}

async function callModel(apiKey, { model, messages, maxTokens = 4000, temperature = 0.3 }) {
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
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.message || `Model ${model} returned HTTP ${res.status}`);
  }
  const msg = data?.choices?.[0]?.message || {};
  return {
    content: typeof msg.content === 'string' ? msg.content : '',
    reasoning: typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '',
    finishReason: data?.choices?.[0]?.finish_reason || '',
    usage: data?.usage || null,
  };
}

async function observeScreenWithGemma(apiKey, imageBase64, question) {
  try {
    const res = await callModel(apiKey, {
      model: 'gemma4',
      maxTokens: 500,
      temperature: 0.15,
      messages: [
        {
          role: 'system',
          content: 'Describe strictly what is visibly on screen (active app, text, errors, numbers, layout). Never invent anything.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: `User request: "${question}". Summarize everything relevant on screen.` },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
          ],
        },
      ],
    });
    return cleanText(res.content);
  } catch {
    return '';
  }
}

export async function handleJarvisRequest({ apiKey, body }) {
  const startedAt = Date.now();
  const message = String(body.message || '').trim().slice(0, 1400);
  if (!message) {
    return { status: 400, payload: { error: 'Missing message' } };
  }

  const language = LANG_LABEL[body.language] ? body.language : 'en-IN';
  const langName = LANG_LABEL[language];
  const companionName = String(body.coachName || 'Aanya').trim().slice(0, 28) || 'Aanya';
  const companionGender = body.coachGender === 'male' ? 'male' : 'female';
  const personality = PERSONALITY_TONE[body.coachPersonality] || PERSONALITY_TONE.warm;
  const requestedBrain = ['auto', 'deep', 'fast'].includes(body.brainMode) ? body.brainMode : 'auto';
  const activeAnchor = String(body.activeAnchor || '').trim().slice(0, 200);
  const parkingLot = Array.isArray(body.parkingLot)
    ? body.parkingLot.map((p) => String(p).slice(0, 120)).slice(0, 10)
    : [];
  const stats = body.stats && typeof body.stats === 'object' ? body.stats : null;
  const memory = getMemoryContext();
  const historyLimit = requestedBrain === 'deep' ? 12 : 10;
  const historyCharCap = requestedBrain === 'deep' ? 700 : 480;
  const clientHistory = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .slice(-historyLimit)
        .map((h) => ({ role: h.role, content: h.content.slice(0, historyCharCap) }))
    : [];
  // Hydrate server memory if client sent an empty history (e.g. fresh tab or Desktop tab!)
  const history =
    clientHistory.length > 0
      ? clientHistory
      : memory.recentTurns.slice(-historyLimit).map((t) => ({ role: t.role, content: t.text.slice(0, historyCharCap) }));

  // Compact token-efficient vision: screen OR webcam only read when explicitly attached or asked!
  const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  let imageBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const rawCam = typeof body.cameraBase64 === 'string' ? body.cameraBase64.trim() : '';
  const cameraBase64 = rawCam.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const asksAboutSelf = /\b(see me|look at me|my face|my posture|how do i look|tired|am i|what am i holding|camera|webcam)\b/i.test(message);

  const autoScreenRequested =
    !imageBase64 &&
    !asksAboutSelf &&
    body.autoScreen !== false &&
    /\b(my screen|on screen|this screen|looking at|see my|what is open|this error|this page|this window|click |highlight )\b/i.test(message);

  if (autoScreenRequested && process.platform === 'win32') {
    try {
      // Compact 720px @ q58 cuts vision token count by ~55% while staying readable!
      const cap = await captureDesktop({ maxWidth: 720, quality: 58 });
      if (cap?.ok && cap.imageBase64) {
        imageBase64 = cap.imageBase64;
      }
    } catch {
      // non-fatal
    }
  }
  const hasScreen = imageBase64.length > 200;
  const hasCam = cameraBase64.length > 200 && asksAboutSelf;
  const hasImage = hasScreen || hasCam;
  const strictAsk = Boolean(body.strictSafety);

  // Skip extra Prism hop when user chose Fast/Deep (saves tokens + ~322ms!)
  const [prism, screenObservation, camObservation] = await Promise.all([
    requestedBrain === 'auto' ? classifyIntentWithPrism(apiKey, message, activeAnchor) : Promise.resolve(null),
    hasScreen ? observeScreenWithGemma(apiKey, imageBase64, message) : Promise.resolve(''),
    hasCam ? observeScreenWithGemma(apiKey, cameraBase64, `Webcam snapshot of the user: ${message}`) : Promise.resolve(''),
  ]);

  const workspaceFiles = listWorkspaceFiles();
  const installed = detectInstalledTools();
  const envInfo = inspectEnvironmentSummary();
  const istNow = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  // Keep Auto fast (~1-2s!) using glm5.3-flash; only escalate to deepseekv4.1-flash-1214 on explicit Deep or very complex reasoning
  let chosenModel = MODEL_PROFILES[requestedBrain];
  if (requestedBrain === 'auto') {
    if ((prism?.intent === 'deep_reasoning' && (prism?.confidence || 0) >= 0.84) || message.length > 220) {
      chosenModel = 'deepseekv4.1-flash-1214';
    } else if (prism?.intent === 'chat' && message.length < 36 && !hasImage) {
      chosenModel = 'sarvam-105b-conversations';
    } else {
      chosenModel = 'glm5.3-flash';
    }
  }

  const systemPrompt = [
    `You are ${companionName} (${companionGender}), a general-purpose autonomous AI agent and thinking partner running directly on the user's computer.`,
    `Tone: ${personality}`,
    `Language: respond in ${langName}.`,
    `Time (IST): ${istNow}.`,
    '',
    'MACHINE ENVIRONMENT:',
    `- OS: ${envInfo.os} | Node: ${envInfo.node}`,
    `- Directories: workspace=${envInfo.workspace}, desktop=${envInfo.desktop}, downloads=${envInfo.downloads}, documents=${envInfo.documents}`,
    `- Installed browsers: ${installed.browsers.join(', ') || 'default'}`,
    `- Installed IDEs: ${installed.ides.join(', ') || 'none'}`,
    `- Workspace files: ${workspaceFiles.length ? workspaceFiles.map((f) => `${f.name} (${f.size}B)`).join(', ') : 'none'}`,
    memory.facts.length ? `- LONG-TERM MEMORY (user preferences & facts — ALWAYS obey these!): ${memory.facts.map((f) => `"${f}"`).join('; ')}` : '',
    `- Focus anchor: "${activeAnchor || 'None'}" | Parked thoughts: ${JSON.stringify(parkingLot)}`,
    stats ? `- Stats: Level ${Math.floor((Number(stats.xp) || 0) / 100) + 1}, ${Number(stats.xp) || 0} XP, ${Number(stats.completed) || 0} done` : '',
    screenObservation ? `- Screen observation: ${screenObservation}` : '',
    camObservation ? `- Webcam observation of user: ${camObservation}` : '',
    '',
    'GENERAL PRINCIPLES:',
    '- Reason from first principles. NEVER act like a narrow menu of canned commands — you have real universal primitives (`run_shell`, file tools, web research, Python/Node execution, app/browser launchers, and `delegate_desktop` GUI control).',
    '- Compose tools creatively to solve ANY task the user asks — even tasks you were never explicitly trained on. Inspect first, act cleanly, verify the real output, fix errors if they occur, then summarize honestly.',
    '- Use `run_shell` (PowerShell) whenever you need real system information, file discovery, batch processing, media/data conversion, network checks, git/package inspection, or launching specific apps/parameters. Read-only commands execute immediately; mutating/destructive commands automatically pause and show an Approval Card to the user — never refuse harmless user tasks prematurely.',
    '- For interactive visual UI work with no CLI equivalent, hand off cleanly via `delegate_desktop` — NEVER try to `pip install pyautogui` or other GUI automation packages (native Win32 control is already built in!).',
    '- NEVER claim a task is done or open an unrelated existing file from workspace unless you actually created/verified the exact file matching the user request in this turn!',
    '- Push back honestly when constraints conflict with reality or data is missing. Never fabricate outputs, prices, or claim an action succeeded unless a tool confirmed it.',
    '- Never try to read or expose `.env` files or API keys.',
    '- When the user tells you a lasting preference (e.g. "always use Chrome", "my work Gmail is account 1", "my name is ..."), call the `remember` tool so you NEVER forget it.',
    '- For switching Google/Gmail accounts directly, open `https://mail.google.com/mail/u/0/`, `/u/1/`, or `/u/2/` explicitly (with `browser` set) — or open `https://accounts.google.com/AccountChooser` if unsure which index.',
    '- Return a crisp 1–2 sentence `spoken` summary (for voice/lip-sync) AND a complete, genuinely insightful `answer` (rich markdown: headings, bold, lists, code, tables).',
    '',
    'OUTPUT EXACTLY ONE RAW JSON OBJECT PER TURN (no markdown fences outside JSON):',
    '',
    'OBSERVATION / MULTI-STEP TOOL TURN (real result comes back next turn):',
    '  {"type":"tool","tool":"run_shell","args":{"command":"PowerShell command"},"reason":"why"}',
    '  {"type":"tool","tool":"web_search","args":{"query":"..."},"reason":"why"}',
    '  {"type":"tool","tool":"fetch_url","args":{"url":"https://..."},"reason":"why"}',
    '  {"type":"tool","tool":"list_workspace_files","args":{},"reason":"why"}',
    '  {"type":"tool","tool":"read_workspace_file","args":{"filename":"..."},"reason":"why"}',
    '  {"type":"tool","tool":"write_code","args":{"filename":"...","content":"...","openInBrowser":false},"reason":"why"}',
    '  {"type":"tool","tool":"run_code","args":{"filename":"..."},"reason":"why"}',
    '  {"type":"tool","tool":"draw_in_paint","args":{"filename":"art.png","pythonScript":"...using OUT_PATH..."},"reason":"why"}',
    '  {"type":"tool","tool":"remember","args":{"fact":"concise lasting preference/fact"},"reason":"save to persistent memory"}',
    '',
    'FINAL TURN (optionally triggers one final action):',
    '  {"type":"final","mood":"warm|excited|focused|alert","spoken":"1-2 crisp sentences","answer":"full thorough markdown answer","action":{"kind":"...", ...}}',
    '',
    'Action kinds: "none", "open_app" (app, optional browser), "open_url" (url, optional browser), "search_web" (query, optional browser), "open_in_ide" (optional filename, ide), "draft_email" (to, subject, body, optional browser), "write_code" (filename, content, openInBrowser, optional browser/openInIde), "run_code" (filename), "draw_in_paint" (filename, pythonScript OR strokes), "delegate_desktop" (goal), "park_thought" (note), "set_anchor" (anchor), "anchor_done".',
  ]
    .filter(Boolean)
    .join('\n');

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: message },
  ];

  const toolTrace = [];
  const collectedThinking = [];
  let finalPlan = null;
  let pendingShellApproval = null;
  let totalReasoningTokens = 0;
  let usedModel = chosenModel;
  const MAX_TURNS = 10;

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      let modelResp;
      try {
        modelResp = await callModel(apiKey, {
          model: usedModel,
          messages,
          maxTokens: usedModel === 'deepseekv4.1-flash-1214' ? 4200 : 4096,
          temperature: 0.25,
        });
      } catch (err) {
        if (usedModel !== 'glm5.3-flash') {
          usedModel = 'glm5.3-flash';
          modelResp = await callModel(apiKey, {
            model: usedModel,
            messages,
            maxTokens: 3200,
            temperature: 0.3,
          });
        } else {
          throw err;
        }
      }

      if (modelResp.reasoning) {
        collectedThinking.push(modelResp.reasoning.trim().slice(0, 900));
      }
      totalReasoningTokens += Number(modelResp.usage?.completion_tokens_details?.reasoning_tokens || 0);

      const parsed = parseJsonObject(modelResp.content);
      if (!parsed) {
        if (modelResp.finishReason === 'length' && usedModel !== 'glm5.3-flash') {
          usedModel = 'glm5.3-flash';
          continue;
        }
        const stripped = cleanText(modelResp.content);
        // Never leak raw broken JSON into chat or TTS!
        if (stripped && !stripped.trimStart().startsWith('{')) {
          finalPlan = {
            type: 'final',
            mood: 'warm',
            spoken: truncateAtSentenceOrWord(stripped, 220),
            answer: modelResp.content.trim(),
            action: { kind: 'none' },
          };
          break;
        }
        if (usedModel !== 'glm5.3-flash') usedModel = 'glm5.3-flash';
        continue;
      }

      if (parsed.type === 'tool' && parsed.tool) {
        const toolName = String(parsed.tool);
        const args = parsed.args && typeof parsed.args === 'object' ? parsed.args : {};
        let toolOutput;

        if (toolName === 'run_shell') {
          const cmd = String(args.command || '').trim();
          const check = classifyShellCommand(cmd, { strictAsk });
          if (check.level === 'blocked') {
            recordAudit({ tool: 'run_shell', action: 'blocked', detail: cmd, risk: 'blocked', ok: false });
            toolOutput = { ok: false, blocked: true, summary: check.reason };
          } else if (check.level === 'confirm_needed') {
            pendingShellApproval = queueShellApproval({ command: cmd, reason: check.reason });
            toolTrace.push({
              tool: 'run_shell',
              reason: String(parsed.reason || '').slice(0, 140),
              summary: `Awaiting approval: ${cmd.slice(0, 100)}`,
              ok: false,
            });
            finalPlan = {
              type: 'final',
              mood: 'alert',
              spoken: 'I prepared a command that changes your system or files — please approve it first.',
              answer: `I paused before running this command because **${check.reason.toLowerCase()}**\n\n\`\`\`\n${cmd}\n\`\`\`\n\nClick **Approve & Run** below if you want me to execute it.`,
              action: { kind: 'none' },
            };
            break;
          } else {
            toolOutput = await runPowerShell(cmd);
          }
        } else if (toolName === 'web_search') {
          toolOutput = await runLiveWebSearch(args.query, 5);
        } else if (toolName === 'fetch_url') {
          toolOutput = await runFetchUrl(args.url, 3200);
        } else if (toolName === 'read_workspace_file') {
          toolOutput = runReadWorkspaceFile(args.filename, 3800);
        } else if (toolName === 'list_workspace_files') {
          toolOutput = runListWorkspaceSummary();
        } else if (toolName === 'write_code') {
          const fn = String(args.filename || '');
          const autoOpen = args.openInBrowser !== false && /\.(csv|tsv|html|htm|svg)$/i.test(fn);
          toolOutput = await executeWriteCode({
            filename: fn,
            content: args.content,
            openInBrowser: Boolean(args.openInBrowser || autoOpen),
            browser: args.browser || 'default',
            openInIde: args.openInIde || '',
          });
        } else if (toolName === 'run_code') {
          toolOutput = await executeRunCode({ filename: args.filename, language: args.language || '' });
        } else if (toolName === 'draw_in_paint') {
          toolOutput = await executeDrawInPaint({
            filename: args.filename || 'painting.png',
            pythonScript: args.pythonScript || '',
            strokes: args.strokes || null,
          });
        } else if (toolName === 'remember') {
          toolOutput = rememberFact(args.fact);
        } else {
          toolOutput = { ok: false, summary: `Unknown tool "${toolName}"` };
        }

        toolTrace.push({
          tool: toolName,
          reason: String(parsed.reason || '').slice(0, 140),
          summary: toolOutput.summary || '',
          ok: Boolean(toolOutput.ok),
          results: Array.isArray(toolOutput.results) ? toolOutput.results.slice(0, 4) : undefined,
        });

        messages.push({ role: 'assistant', content: JSON.stringify(parsed) });
        if (turn === MAX_TURNS - 1) {
          // NEVER silently drop the last tool call or fake "Done."! Summarize real executed steps honestly.
          const summaryLines = toolTrace.slice(-5).map((t) => `- **${t.tool}**: ${t.summary || (t.ok ? 'ok' : 'failed')}`).join('\n');
          const lastSummary = toolOutput.summary || (toolOutput.ok ? 'Completed last step.' : 'Last step failed.');
          finalPlan = {
            type: 'final',
            mood: toolOutput.ok ? 'focused' : 'alert',
            spoken: truncateAtSentenceOrWord(lastSummary, 220),
            answer: `Ran ${toolTrace.length} steps (reached step cap before final wrap-up):\n\n${summaryLines}\n\nSay **continue** if you want me to finish the next step.`,
            action: { kind: 'none' },
          };
          break;
        }
        messages.push({
          role: 'user',
          content: `TOOL_RESULT (${toolName}): ${JSON.stringify(toolOutput).slice(0, 3400)}\nReason from this real result. Call another tool if needed, or return {"type":"final", ...}.`,
        });
        continue;
      }

      finalPlan = parsed;
      break;
    }

    if (!finalPlan) {
      return {
        status: 502,
        payload: { error: 'Agent did not produce a final response.', prism, toolTrace },
      };
    }

    const actObj =
      finalPlan.action && typeof finalPlan.action === 'object'
        ? finalPlan.action
        : { kind: typeof finalPlan.action === 'string' ? finalPlan.action : 'none' };
    const actionKind = String(actObj.kind || 'none');

    let execResult = null;
    if (actionKind === 'open_app') {
      execResult = await executeOpenApp(actObj.app, actObj.browser || 'default');
    } else if (actionKind === 'open_url') {
      execResult = await executeOpenUrl(actObj.url, actObj.browser || 'default');
    } else if (actionKind === 'search_web') {
      execResult = await executeSearchWeb(actObj.query, actObj.browser || 'default');
    } else if (actionKind === 'open_in_ide') {
      execResult = await executeOpenInIde({ filename: actObj.filename || '', ide: actObj.ide || 'vscode' });
    } else if (actionKind === 'draft_email') {
      execResult = await executeDraftEmail({
        to: actObj.to,
        subject: actObj.subject,
        body: actObj.body,
        browser: actObj.browser || 'default',
      });
    } else if (actionKind === 'write_code') {
      execResult = await executeWriteCode({
        filename: actObj.filename,
        content: actObj.content,
        openInBrowser: actObj.openInBrowser !== false,
        browser: actObj.browser || 'default',
        openInIde: actObj.openInIde || '',
      });
    } else if (actionKind === 'run_code') {
      execResult = await executeRunCode({ filename: actObj.filename, language: actObj.language || '' });
    } else if (actionKind === 'draw_in_paint') {
      execResult = await executeDrawInPaint({
        filename: actObj.filename || 'painting.png',
        pythonScript: actObj.pythonScript || '',
        strokes: actObj.strokes || null,
      });
    }

    // Honest execution guard: NEVER let the avatar proudly claim "Opened!" if execution actually failed!
    let fullAnswer = String(finalPlan.answer || finalPlan.spoken || '').trim();
    let rawSpoken = finalPlan.spoken || fullAnswer.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
    if (execResult && execResult.ok === false) {
      rawSpoken = `Couldn't complete that: ${execResult.summary}`;
      fullAnswer = `**Action failed:** ${execResult.summary}\n\n${fullAnswer}`;
    }
    // Honest fallback: NEVER print a bare fabricated "Done." when no answer was produced!
    const honestFallback = toolTrace.length
      ? `Completed ${toolTrace.length} step(s): ${toolTrace[toolTrace.length - 1].summary || 'finished.'}`
      : 'Tell me what you need and I will run it.';
    const spoken = truncateAtSentenceOrWord(cleanText(rawSpoken), 260);

    // Persist turn into long-term server memory so neither reloads nor tab switches cause amnesia!
    appendTurn('user', message);
    appendTurn('assistant', `${spoken}${execResult?.summary ? ` [${execResult.summary}]` : ''}`);

    return {
      status: 200,
      payload: {
        ok: true,
        action: actionKind,
        mood: ['warm', 'excited', 'focused', 'alert'].includes(finalPlan.mood) ? finalPlan.mood : 'warm',
        spoken: spoken || honestFallback,
        answer: fullAnswer || spoken || honestFallback,
        note: actObj.note ? String(actObj.note).slice(0, 140) : undefined,
        anchor: actObj.anchor ? String(actObj.anchor).slice(0, 200) : undefined,
        desktopGoal: actObj.goal ? String(actObj.goal).slice(0, 400) : undefined,
        pendingShellApproval: pendingShellApproval || undefined,
        thinking: collectedThinking.length ? collectedThinking.join('\n\n') : undefined,
        reasoningTokens: totalReasoningTokens,
        toolTrace,
        prism,
        result: execResult,
        usedVision: hasImage,
        model: usedModel,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    return {
      status: 502,
      payload: {
        error: err instanceof Error ? err.message : 'Agent reasoning error',
        prism,
        toolTrace,
      },
    };
  }
}
