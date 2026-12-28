/**
 * kili · Business Desk Engine — POST /api/business/analyze
 * Built for Indian SMBs, D2C founders, agencies, clinics & freelancers.
 *
 * Combines 4 real Sarvam models in parallel:
 *  1. Sarvam Prism (/v2/systemone) -> calibrated business triage (category, urgency, revenueRisk, churnRisk)
 *  2. Clef 27B (/v2/systemone)     -> multimodal screenshot/bill/quote risk check when image attached
 *  3. gemma4                       -> accurate OCR/visual extraction when photo/screenshot attached
 *  4. glm5.3-flash / deepseekv4.1  -> deep ₹/GST math, strategy, WhatsApp + Gmail drafts & real HTML/CSV deliverables
 */
import { executeWriteCode } from './agentActions.mjs';
import { appendTurn, getMemoryContext } from './memoryStore.mjs';
import { recordAudit } from './safetyNet.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

const LANG_MAP = {
  'en-IN': 'natural crisp Indian English',
  'hi-IN': 'Hindi (Devanagari script)',
  'ml-IN': 'Malayalam (Malayalam script)',
  'ta-IN': 'Tamil (Tamil script)',
  'te-IN': 'Telugu (Telugu script)',
  'kn-IN': 'Kannada (Kannada script)',
  'bn-IN': 'Bengali (Bengali script)',
  'mr-IN': 'Marathi (Devanagari script)',
  'gu-IN': 'Gujarati (Gujarati script)',
  'pa-IN': 'Punjabi (Gurmukhi script)',
  'od-IN': 'Odia (Odia script)',
  'en-US': 'global English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'de-DE': 'German',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pt-BR': 'Brazilian Portuguese',
  'ar-SA': 'Arabic',
};

function unescapeJsonStr(s) {
  return String(s || '')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function extractStringField(src, key) {
  const re = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const m = src.match(re);
  return m ? unescapeJsonStr(m[1]) : '';
}

function extractArrayField(src, key) {
  const re = new RegExp(`"${key}"\\s*:\\s*\\[([\\s\\S]*?)\\]`);
  const m = src.match(re);
  if (!m) return [];
  const items = [];
  const itemRe = /"((?:\\.|[^"\\])*)"/g;
  let im;
  while ((im = itemRe.exec(m[1])) !== null) {
    items.push(unescapeJsonStr(im[1]));
  }
  return items;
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
  // Salvage truncated JSON cleanly (e.g. if HTML deliverable hit max_tokens) so raw JSON NEVER leaks!
  const headline = extractStringField(cleaned, 'headline');
  const spokenBrief = extractStringField(cleaned, 'spokenBrief');
  const summary = extractStringField(cleaned, 'summary');
  if (headline || spokenBrief || summary) {
    const emailBlockMatch = cleaned.match(/"emailDraft"\s*:\s*\{([\s\S]*?)\}/);
    const emailBlock = emailBlockMatch ? emailBlockMatch[1] : '';
    const emailDraft = emailBlock
      ? {
          to: extractStringField(emailBlock, 'to'),
          subject: extractStringField(emailBlock, 'subject'),
          body: extractStringField(emailBlock, 'body'),
        }
      : null;
    return {
      headline: headline || 'Executive Analysis',
      spokenBrief: spokenBrief || headline || 'Analysis ready.',
      moneyImpact: extractStringField(cleaned, 'moneyImpact'),
      summary: summary || spokenBrief || '',
      redFlags: extractArrayField(cleaned, 'redFlags'),
      nextSteps: extractArrayField(cleaned, 'nextSteps'),
      whatsappDraft: extractStringField(cleaned, 'whatsappDraft'),
      emailDraft: emailDraft && (emailDraft.subject || emailDraft.body) ? emailDraft : null,
      deliverable: null,
      _salvaged: true,
    };
  }
  return null;
}

function buildFallbackPrintHtml(parsed, business) {
  const esc = (v) =>
    String(v || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const rows = (parsed.nextSteps || [])
    .map((step, i) => `<tr><td>${i + 1}</td><td>${esc(step)}</td></tr>`)
    .join('');
  const flags = (parsed.redFlags || []).map((f) => `<li>${esc(f)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(parsed.headline)}</title>
<style>body{font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:780px;margin:32px auto;padding:24px;color:#111;border:1px solid #d6deda;line-height:1.5}
h1{font-size:22px;margin:0 0 6px} .meta{font-size:12px;color:#555;border-bottom:2px solid #111;padding-bottom:12px;margin-bottom:18px}
.impact{background:#111;color:#fff;padding:10px 14px;font-weight:600;margin-bottom:18px}
h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#157a41;margin:18px 0 8px}
pre{white-space:pre-wrap;font-family:inherit;background:#f4f7f5;padding:12px;border:1px solid #d6deda}
table{width:100%;border-collapse:collapse} td{padding:7px 9px;border:1px solid #d6deda;font-size:13px}
@media print{body{border:none;margin:0}}</style></head><body>
<h1>${esc(business?.name || 'Business Brief')}</h1>
<div class="meta">${esc(business?.industry || '')} · ${esc(parsed.headline)} · ${new Date().toLocaleDateString('en-IN')}</div>
${parsed.moneyImpact ? `<div class="impact">${esc(parsed.moneyImpact)}</div>` : ''}
<h2>Summary</h2><pre>${esc(parsed.summary)}</pre>
${flags ? `<h2>Key Risks</h2><ul>${flags}</ul>` : ''}
${rows ? `<h2>Action Plan</h2><table>${rows}</table>` : ''}
${parsed.emailDraft?.body ? `<h2>Formal Notice / Draft</h2><pre>Subject: ${esc(parsed.emailDraft.subject)}\n\n${esc(parsed.emailDraft.body)}</pre>` : ''}
</body></html>`;
}

function cleanText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/\s+/g, ' ').trim();
}

async function runPrismTriage(apiKey, inputText, businessProfile) {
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
        state: JSON.stringify({
          business: businessProfile?.name || 'Indian SMB',
          industry: businessProfile?.industry || 'General Business',
          input: inputText.slice(0, 1200),
        }),
        questions: {
          category: {
            type: 'choice',
            instructions: 'Classify this business owner task or incoming message.',
            criteria: {
              collections: 'Overdue payment, invoice chasing, accounts receivable, or late client settlement',
              customer_issue: 'Customer complaint, refund request, bad review, delivery issue, or churn threat',
              vendor_quote: 'Supplier quote, procurement, pricing comparison, GST bill, or contract negotiation',
              sales_lead: 'Inbound lead, client inquiry, proposal request, or pricing deal',
              operations: 'Hiring, SOP, inventory, scheduling, marketing plan, or internal ops decision',
            },
          },
          urgency: {
            type: 'score',
            instructions: 'How urgent is this for cashflow, reputation, or operations?',
            criteria: ['low', 'moderate', 'high', 'critical'],
          },
          revenue_risk: {
            type: 'noul',
            instructions: 'Is meaningful money, margin, or recurring revenue directly at risk if handled poorly?',
          },
          churn_risk: {
            type: 'noul',
            instructions: 'Is there a real risk of losing a customer, vendor, or key business relationship?',
          },
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const cat = data?.answers?.category;
    const urg = data?.answers?.urgency;
    const rev = data?.answers?.revenue_risk;
    const chu = data?.answers?.churn_risk;
    return {
      model: 'sarvam-prism',
      category: cat?.choice || 'operations',
      categoryConfidence: Number(cat?.confidence ?? 0),
      urgencyScore: Number(urg?.score ?? 0), // 0..3
      urgencyPct: Math.min(100, Math.round(((Number(urg?.score ?? 1) + 0.5) / 4) * 100)),
      revenueRiskPct: Math.round(Number(rev?.probabilities?.yes ?? 0.5) * 100),
      churnRiskPct: Math.round(Number(chu?.probabilities?.yes ?? 0.3) * 100),
    };
  } catch {
    return null;
  }
}

async function runClefImageCheck(apiKey, imageBase64, inputText) {
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'clef',
        state: JSON.stringify({ instruction: 'Evaluate this business document, bill, quote, or message screenshot.', note: inputText.slice(0, 400) }),
        images: [`data:image/jpeg;base64,${imageBase64}`],
        questions: {
          doc_risk: {
            type: 'choice',
            instructions: 'What kind of risk or red flag is visible in this document or screenshot?',
            criteria: {
              clean: 'Fair, standard terms with clear numbers and no obvious hidden charges',
              hidden_cost: 'Hidden fees, confusing tax/GST charges, unfair margin, or overpriced line items',
              escalation: 'Angry message, legal threat, payment refusal, or urgent dispute',
              missing_info: 'Missing GSTIN, payment date, invoice number, terms, or incomplete breakdown',
            },
          },
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const r = data?.answers?.doc_risk;
    return r
      ? { model: 'clef', flag: r.choice || 'clean', confidence: Math.round(Number(r.confidence ?? 0) * 100) }
      : null;
  } catch {
    return null;
  }
}

async function readImageWithGemma(apiKey, imageBase64, note) {
  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        model: 'gemma4',
        temperature: 0.1,
        max_tokens: 700,
        messages: [
          {
            role: 'system',
            content: 'Extract all exact text, line items, prices, GST/tax figures, dates, names, and terms visibly shown in this business image. Never invent missing numbers.',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: note ? `Business note: ${note}` : 'Extract every detail from this business document/screenshot.' },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return cleanText(data?.choices?.[0]?.message?.content || '');
  } catch {
    return '';
  }
}

export async function handleBusinessAnalyze({ apiKey, body }) {
  const startedAt = Date.now();
  const input = String(body.input || '').trim().slice(0, 3500);
  const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const imageBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const hasImage = imageBase64.length > 200;

  if (!input && !hasImage) {
    return { status: 400, payload: { error: 'Describe a business task or attach a document/screenshot.' } };
  }

  const language = LANG_MAP[body.language] ? body.language : 'en-IN';
  const langName = LANG_MAP[language];
  const deep = Boolean(body.deep);
  const business = body.businessProfile && typeof body.businessProfile === 'object' ? body.businessProfile : {};
  const memory = getMemoryContext();

  // Parallel fast perception: Prism triage + Clef image flag + gemma4 extraction!
  const [triage, clefCheck, extractedText] = await Promise.all([
    runPrismTriage(apiKey, input || 'Attached business document', business),
    hasImage ? runClefImageCheck(apiKey, imageBase64, input) : Promise.resolve(null),
    hasImage ? readImageWithGemma(apiKey, imageBase64, input) : Promise.resolve(''),
  ]);

  const model = deep ? 'deepseekv4.1-flash-1214' : 'glm5.3-flash';
  const systemPrompt = [
    `You are ${business.assistantName || 'Lina'}, a sharp AI Chief of Staff for an Indian business owner.`,
    `Business context: name="${business.name || 'My Business'}", industry="${business.industry || 'SMB'}", tone="${business.tone || 'firm yet polite'}", policy="${business.policy || 'standard Indian GST & Net-15 terms'}".`,
    memory.facts.length ? `Saved owner preferences: ${memory.facts.slice(-8).join('; ')}` : '',
    `Respond strictly in ${langName} (keep email/WhatsApp drafts crisp & ready to send in the most practical language for the client, defaulting to professional English unless asked otherwise).`,
    triage ? `Sarvam Prism triage: category=${triage.category}, urgency=${triage.urgencyPct}%, revenue_risk=${triage.revenueRiskPct}%, churn_risk=${triage.churnRiskPct}%.` : '',
    clefCheck ? `Clef 27B image check: flag=${clefCheck.flag} (${clefCheck.confidence}% confidence).` : '',
    '',
    'Produce practical, zero-fluff executive output with REAL numbers, GST/margin math when relevant, and ready-to-send replies.',
    'NEVER invent fake numbers not implied by the input — flag missing data explicitly.',
    'Return ONLY ONE valid raw JSON object (no markdown fences outside JSON):',
    '{',
    '  "headline": "Sharp 5-9 word executive headline",',
    '  "spokenBrief": "Crisp 1-2 sentence audio briefing for voice/lip-sync (max 32 words)",',
    '  "moneyImpact": "Single sharp ₹ figure or range (e.g. ₹1,85,000 overdue · ~₹2,775/mo carrying cost)",',
    '  "summary": "Thorough executive analysis & recommendation in clean markdown (headings, bullets, exact math table if numbers present)",',
    '  "redFlags": ["concrete risk or missing detail #1", "risk #2", "risk #3"],',
    '  "nextSteps": ["physical action #1", "action #2", "action #3"],',
    '  "whatsappDraft": "Short, natural, ready-to-send WhatsApp message",',
    '  "emailDraft": {"to":"","subject":"...","body":"clean professional email body"},',
    '  "deliverable": {"create":true|false,"filename":"clean_name.html OR .csv","content":"Compact, polished self-contained HTML print-to-PDF (keep <= 2400 chars, clean minimal CSS, no verbose comments) OR valid CSV spreadsheet — zero placeholders if data exists"}',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  const userContent = [
    input ? `BUSINESS SITUATION:\n${input}` : '',
    extractedText ? `\nEXTRACTED FROM ATTACHED IMAGE:\n${extractedText}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  try {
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
        temperature: 0.25,
        max_tokens: 6500,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { status: res.status, payload: { error: data?.error?.message || 'Business brain error', triage, clefCheck } };
    }

    const raw = data?.choices?.[0]?.message?.content || '';
    const reasoning = data?.choices?.[0]?.message?.reasoning_content || '';
    const parsed = parseJsonObject(raw);
    if (!parsed) {
      const safeClean = cleanText(raw).replace(/```json[\s\S]*/i, '').trim();
      const neverRawJson = safeClean && !safeClean.startsWith('{') && !safeClean.startsWith('`');
      return {
        status: 200,
        payload: {
          ok: true,
          headline: 'Executive Analysis',
          spokenBrief: neverRawJson ? safeClean.slice(0, 220) : 'Brief ready — please retry for full structured output.',
          moneyImpact: '',
          summary: neverRawJson ? safeClean : 'The model output was truncated before closing JSON. Try again or toggle Deep mode.',
          redFlags: [],
          nextSteps: [],
          whatsappDraft: '',
          emailDraft: null,
          deliverable: null,
          triage,
          clefCheck,
          extractedText: extractedText || undefined,
          model,
          latencyMs: Date.now() - startedAt,
        },
      };
    }

    // If JSON was salvaged from truncation and the task wanted a print-ready HTML doc, synthesize a crisp one!
    if (parsed._salvaged && !parsed.deliverable && /\b(html|pdf|statement|invoice|quote|quotation|credit note|report)\b/i.test(input)) {
      const slug = (parsed.headline || 'business_brief').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32) || 'business_brief';
      parsed.deliverable = {
        create: true,
        filename: `${slug}.html`,
        content: buildFallbackPrintHtml(parsed, business),
      };
    }

    // Save real deliverable file to agent_workspace when writable, AND always return content for instant download/preview on Vercel!
    let savedDeliverable = null;
    if (parsed.deliverable && parsed.deliverable.create && parsed.deliverable.filename && parsed.deliverable.content) {
      const safeName = String(parsed.deliverable.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const contentStr = String(parsed.deliverable.content);
      const isCsv = safeName.toLowerCase().endsWith('.csv');
      try {
        const writeRes = await executeWriteCode({
          filename: safeName,
          content: contentStr,
          openInBrowser: false,
        });
        if (writeRes.ok) {
          savedDeliverable = {
            filename: writeRes.filename,
            previewUrl: writeRes.previewUrl || `/workspace/${encodeURIComponent(writeRes.filename)}`,
            summary: writeRes.summary,
            isCsv,
            content: contentStr.slice(0, 65000),
          };
        }
      } catch {
        // Serverless read-only FS fallback
      }
      if (!savedDeliverable) {
        savedDeliverable = {
          filename: safeName,
          previewUrl: null,
          summary: `Prepared ${safeName} (${contentStr.length} bytes) — ready to preview or download`,
          isCsv,
          content: contentStr.slice(0, 65000),
        };
      }
    }

    const latencyMs = Date.now() - startedAt;
    appendTurn('user', `[Business Desk] ${input.slice(0, 200)}`);
    appendTurn('assistant', `${parsed.headline || 'Analyzed'}: ${cleanText(parsed.spokenBrief || '').slice(0, 200)}`);
    recordAudit({
      tool: 'business_desk',
      action: triage?.category || 'analyze',
      detail: `${parsed.headline || input.slice(0, 80)}${savedDeliverable ? ` -> ${savedDeliverable.filename}` : ''}`,
      risk: 'safe',
      ok: true,
      durationMs: latencyMs,
    });

    return {
      status: 200,
      payload: {
        ok: true,
        headline: String(parsed.headline || 'Business Brief'),
        spokenBrief: cleanText(parsed.spokenBrief || parsed.headline || 'Brief ready.'),
        moneyImpact: String(parsed.moneyImpact || ''),
        summary: String(parsed.summary || ''),
        redFlags: Array.isArray(parsed.redFlags) ? parsed.redFlags.slice(0, 5).map(String) : [],
        nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps.slice(0, 5).map(String) : [],
        whatsappDraft: String(parsed.whatsappDraft || ''),
        emailDraft:
          parsed.emailDraft && typeof parsed.emailDraft === 'object'
            ? {
                to: String(parsed.emailDraft.to || ''),
                subject: String(parsed.emailDraft.subject || ''),
                body: String(parsed.emailDraft.body || ''),
              }
            : null,
        deliverable: savedDeliverable,
        triage,
        clefCheck,
        extractedText: extractedText || undefined,
        thinking: reasoning ? String(reasoning).slice(0, 900) : undefined,
        reasoningTokens: Number(data?.usage?.completion_tokens_details?.reasoning_tokens || 0),
        model,
        latencyMs,
      },
    };
  } catch (err) {
    return {
      status: 502,
      payload: { error: err instanceof Error ? err.message : 'Network error', triage, clefCheck },
    };
  }
}
