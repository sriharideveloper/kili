/**
 * kili · WhatsApp Operations Bridge (server/whatsappApi.mjs)
 * Lets ANY Indian business owner run their shop straight from WhatsApp — NO app required!
 *
 * Supports:
 *  - Meta WhatsApp Cloud API webhook (GET verify + POST messages)
 *  - In-app Live WhatsApp Simulator (text, voice notes via Saaras v4, bill/receipt photos via gemma4 + Clef 27B)
 *  - Fast 0-token regex parser for instant shop entries ("sold 4 cold brews 800", "milk waste 450", "paid 92500")
 *  - Persists every message & every transaction straight into server/db.mjs!
 */
import { getTenantId } from './auth.mjs';
import { addRecord, addWhatsAppMessage, computeSummary, getDbState, updateRecord } from './db.mjs';
import { handlePulseScan } from './pulseApi.mjs';

const SARVAM_BASE = 'https://api.sarvam.ai';

function cleanStr(s) {
  return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function parseFastZeroTokenEntry(text) {
  const t = String(text || '').trim();
  const low = t.toLowerCase();
  if (!t || /\?/.test(t) || /\b(how|who|status|pulse|report|summary|leak|bleed|check)\b/i.test(low)) {
    return null;
  }

  // Extract ₹ amount cleanly
  const amtMatch = t.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i) || t.match(/\b([\d,]{2,}(?:\.\d+)?)\b/);
  if (!amtMatch) return null;
  const amount = Number(amtMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  // Detect mark-paid ("Zenith paid ₹92,500")
  if (/\b(paid|cleared|received|settled)\b/i.test(low)) {
    return { kind: 'payment', amount, text: t };
  }
  // Detect waste/loss ("milk waste ₹450", "spoiled ₹200", "damaged ₹1,200")
  if (/\b(waste|wasted|spoil|spoiled|damage|damaged|loss|expired|broken)\b/i.test(low)) {
    const label = t.replace(amtMatch[0], '').replace(/\b(today|rs\.?|inr|₹)\b/gi, '').trim() || 'Shop Waste';
    return { kind: 'add', record: { item: label.slice(0, 60), type: 'waste', amount: 0, cost: amount, waste: amount, status: 'paid', source: 'whatsapp' } };
  }
  // Detect expense/bill ("electricity bill ₹4,200", "bought milk ₹1,500", "rent ₹25,000")
  if (/\b(spent|bought|bill|expense|rent|salary|paid vendor|purchase|freight)\b/i.test(low)) {
    const label = t.replace(amtMatch[0], '').replace(/\b(today|rs\.?|inr|₹|spent|bought|for|on)\b/gi, '').trim() || 'Shop Expense';
    return { kind: 'add', record: { item: label.slice(0, 60), type: 'expense', amount: 0, cost: amount, waste: 0, status: 'paid', source: 'whatsapp' } };
  }
  // Detect overdue/credit invoice ("billed Acme ₹45,000 credit", "invoice Ravi ₹12,000 pending")
  if (/\b(invoice|inv|credit|pending|overdue|due|udhaar|balance)\b/i.test(low)) {
    const label = t.replace(amtMatch[0], '').replace(/\b(today|rs\.?|inr|₹|credit|pending|overdue|due)\b/gi, '').trim() || 'Credit Invoice';
    return { kind: 'add', record: { item: label.slice(0, 60), type: 'invoice', amount, cost: 0, waste: 0, status: 'pending', days_due: 0, source: 'whatsapp' } };
  }
  // Detect sale ("sold 4 cold brews ₹800 cash", "order ₹2,400")
  if (/\b(sold|sale|order|earned|got|cash sale|upi)\b/i.test(low)) {
    const label = t.replace(amtMatch[0], '').replace(/\b(today|rs\.?|inr|₹|sold|sale|cash|upi)\b/gi, '').trim() || 'Walk-in Sale';
    return { kind: 'add', record: { item: label.slice(0, 60), type: 'sale', amount, cost: 0, waste: 0, status: 'paid', source: 'whatsapp' } };
  }
  return null;
}

async function transcribeVoiceWithSaaras(apiKey, audioBase64, mimeType = 'audio/wav', language = 'en-IN') {
  const bytes = Buffer.from(audioBase64.replace(/^data:audio\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
  if (bytes.length < 100) return '';
  const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : mimeType.includes('webm') ? 'webm' : 'wav';
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mimeType }), `wa_voice.${ext}`);
  form.append('model', process.env.SARVAM_STT_MODEL || 'saaras:v4');
  form.append('mode', 'codemix');
  if (language) form.append('language_code', language);

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey },
    body: form,
  });
  if (!res.ok) return '';
  const data = await res.json().catch(() => ({}));
  return String(data?.transcript || '').trim();
}

async function parseBillPhotoWithGemma(apiKey, imageBase64, caption) {
  const cleanB64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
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
      max_tokens: 320,
      messages: [
        {
          role: 'system',
          content:
            'Extract vendor/shop bill info as JSON ONLY: {"vendor":"name","total":number,"gst":number,"type":"expense"|"invoice"|"sale","flag":"any hidden fee or missing GSTIN, else empty","summary":"1 short line"}. Never invent numbers.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: caption || 'Read this bill/receipt photo sent on WhatsApp.' },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${cleanB64}` } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => ({}));
  const raw = cleanStr(data?.choices?.[0]?.message?.content || '').replace(/```json|```/gi, '');
  const s = raw.indexOf('{');
  const e = raw.lastIndexOf('}');
  if (s !== -1 && e > s) {
    try {
      return JSON.parse(raw.slice(s, e + 1));
    } catch {
      return null;
    }
  }
  return { summary: raw.slice(0, 180), total: 0, vendor: 'Uploaded Bill', type: 'expense', flag: '' };
}

async function sendMetaWhatsAppReply(to, bodyText) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId || !to) return false;
  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: bodyText.slice(0, 1500) },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function processWhatsAppTurn({ apiKey, text, audioBase64, audioMime, imageBase64, from = 'owner', language = 'en-IN', tenantId = 'default' }) {
  let effectiveText = String(text || '').trim();
  let kind = 'text';
  let mediaLabel = null;
  let tokensMode = '0-token fast parser';

  // 1) Voice note -> Saaras v4 transcription!
  if (audioBase64 && audioBase64.length > 100) {
    kind = 'voice';
    mediaLabel = 'Voice note (Saaras v4)';
    if (!apiKey) {
      const reply = 'Voice notes need a Sarvam API key configured.';
      await addWhatsAppMessage({ direction: 'in', kind, from, text: '[Voice note]', mediaLabel }, tenantId);
      const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply }, tenantId);
      return { ok: false, reply, transcript: '', message: out };
    }
    const transcript = await transcribeVoiceWithSaaras(apiKey, audioBase64, audioMime, language);
    effectiveText = transcript || effectiveText;
    tokensMode = 'Saaras v4 STT';
  }

  // 2) Bill / Receipt / Document photo -> gemma4 OCR -> saves straight into DB!
  if (imageBase64 && imageBase64.length > 200) {
    kind = 'doc';
    mediaLabel = 'Bill / Photo (gemma4)';
    await addWhatsAppMessage({
      direction: 'in',
      kind,
      from,
      text: effectiveText || '[Sent a bill / document photo]',
      mediaLabel,
    }, tenantId);
    if (!apiKey) {
      const reply = 'Photo reading needs a Sarvam API key.';
      const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply }, tenantId);
      return { ok: false, reply, message: out };
    }
    const parsed = await parseBillPhotoWithGemma(apiKey, imageBase64, effectiveText);
    const total = Number(parsed?.total || 0);
    let recOut = null;
    if (total > 0) {
      recOut = await addRecord({
        item: parsed.vendor || 'WhatsApp Bill',
        type: parsed.type || 'expense',
        amount: parsed.type === 'sale' || parsed.type === 'invoice' ? total : 0,
        cost: parsed.type === 'expense' ? total : 0,
        status: parsed.type === 'invoice' ? 'pending' : 'paid',
        note: parsed.gst ? `GST ₹${parsed.gst}` : parsed.summary || '',
        source: 'whatsapp_doc',
      }, tenantId);
    }
    const reply = total > 0
      ? `✅ Saved "${parsed.vendor}" — ₹${total.toLocaleString('en-IN')}${parsed.gst ? ` (GST ₹${parsed.gst})` : ''} to your records.${parsed.flag ? `\n⚠️ Watch out: ${parsed.flag}` : ''}`
      : `📄 Read photo: ${parsed?.summary || 'Could not detect a clear ₹ total.'} Reply with the amount if you want me to save it.`;
    const out = await addWhatsAppMessage({
      direction: 'out',
      kind: 'text',
      from: 'kili',
      text: reply,
      action: total > 0 ? 'record_added' : 'doc_read',
      recordId: recOut?.record?.id || null,
    }, tenantId);
    if (from !== 'owner') void sendMetaWhatsAppReply(from, reply);
    return { ok: true, reply, savedRecord: recOut?.record || null, dbSummary: recOut?.summary, message: out, mode: 'gemma4 doc OCR' };
  }

  // Log inbound text / transcribed voice
  await addWhatsAppMessage({
    direction: 'in',
    kind,
    from,
    text: effectiveText || '[Empty message]',
    mediaLabel,
  }, tenantId);

  if (!effectiveText) {
    const reply = 'Didn’t catch that clearly — send a text like "Sold 4 lattes ₹800", a voice note, or a bill photo.';
    const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply }, tenantId);
    return { ok: true, reply, message: out };
  }

  // 3) Fast 0-token entry parser (updates REAL DB instantly — zero LLM cost!)
  const fast = parseFastZeroTokenEntry(effectiveText);
  if (fast) {
    if (fast.kind === 'payment') {
      const state = await getDbState(tenantId);
      const firstWord = effectiveText.split(/\s+/)[0].toLowerCase();
      const match = state.records.find(
        (r) =>
          /overdue|pending|unpaid|late/.test(String(r.status || '').toLowerCase()) &&
          (r.item.toLowerCase().includes(firstWord) || Math.abs(r.amount - fast.amount) < 5),
      );
      if (match) {
        const updated = await updateRecord(match.id, { status: 'paid', days_due: 0 }, tenantId);
        const reply = `✅ Marked "${match.item}" as PAID (₹${match.amount.toLocaleString('en-IN')}). Remaining overdue: ₹${updated.summary.overdue.toLocaleString('en-IN')}.`;
        const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply, action: 'marked_paid', recordId: match.id }, tenantId);
        if (from !== 'owner') void sendMetaWhatsAppReply(from, reply);
        return { ok: true, reply, savedRecord: updated.record, dbSummary: updated.summary, message: out, mode: tokensMode, transcript: kind === 'voice' ? effectiveText : undefined };
      }
      const added = await addRecord({ item: `Payment: ${effectiveText.slice(0, 48)}`, type: 'sale', amount: fast.amount, cost: 0, status: 'paid', source: 'whatsapp' }, tenantId);
      const reply = `✅ Logged ₹${fast.amount.toLocaleString('en-IN')} payment received. Total revenue: ₹${added.summary.revenue.toLocaleString('en-IN')}.`;
      const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply, action: 'record_added', recordId: added.record.id }, tenantId);
      return { ok: true, reply, savedRecord: added.record, dbSummary: added.summary, message: out, mode: tokensMode, transcript: kind === 'voice' ? effectiveText : undefined };
    }

    const added = await addRecord(fast.record, tenantId);
    const label = fast.record.type === 'waste' ? 'waste' : fast.record.type === 'expense' ? 'expense' : fast.record.type === 'invoice' ? 'pending invoice' : 'sale';
    const val = fast.record.amount || fast.record.cost || fast.record.waste;
    const reply = `✅ Saved ${label}: "${fast.record.item}" (₹${val.toLocaleString('en-IN')}) to your DB.\n📊 Overdue: ₹${added.summary.overdue.toLocaleString('en-IN')} · Revenue: ₹${added.summary.revenue.toLocaleString('en-IN')}`;
    const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply, action: 'record_added', recordId: added.record.id }, tenantId);
    if (from !== 'owner') void sendMetaWhatsAppReply(from, reply);
    return { ok: true, reply, savedRecord: added.record, dbSummary: added.summary, message: out, mode: tokensMode, transcript: kind === 'voice' ? effectiveText : undefined };
  }

  // 4) Otherwise run Live Pulse over the real DB (uses SHA-256 cache for 0-token repeat checks!)
  if (!apiKey) {
    const db = await getDbState(tenantId);
    const s = computeSummary(db.records);
    const reply = `📊 ${db.profile.name}: ${s.count} entries · ₹${s.revenue.toLocaleString('en-IN')} billed · ₹${s.overdue.toLocaleString('en-IN')} overdue (${s.overdueCount}) · ₹${s.waste.toLocaleString('en-IN')} waste.`;
    const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply, action: 'quick_stats' }, tenantId);
    return { ok: true, reply, message: out, mode: '0-token DB summary' };
  }

  const state = await getDbState(tenantId);
  const scan = await handlePulseScan({
    apiKey,
    tenantId,
    body: {
      question: effectiveText,
      records: state.records,
      presetName: state.profile.name,
      businessProfile: state.profile,
      language,
      deep: false,
    },
  });
  const p = scan.payload || {};
  const topFlaw = Array.isArray(p.flaws) && p.flaws[0] ? `\n⚠️ Top issue: ${p.flaws[0].title} (${p.flaws[0].rupeeImpact})` : '';
  const reply = `${p.spokenBrief || p.pulseHeadline || 'Pulse checked.'}${topFlaw}${p.nextMove ? `\n👉 Next: ${p.nextMove}` : ''}${p.cached ? '\n⚡ (0 tokens · cached)' : ''}`;
  const out = await addWhatsAppMessage({ direction: 'out', kind: 'text', from: 'kili', text: reply, action: 'pulse_reply' }, tenantId);
  if (from !== 'owner') void sendMetaWhatsAppReply(from, reply);
  return {
    ok: true,
    reply,
    pulse: p,
    message: out,
    mode: p.cached ? '0-token cached Pulse' : 'Pulse + Sarvam',
    transcript: kind === 'voice' ? effectiveText : undefined,
  };
}

export async function handleWhatsAppWebhook(req, res, url, apiKey, readJson, sendJson) {
  // Meta Cloud API GET verification
  if (url.pathname === '/api/whatsapp/webhook' && req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expected = process.env.WHATSAPP_VERIFY_TOKEN || 'kili-pulse-verify';
    if (mode === 'subscribe' && token === expected && challenge) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain');
      res.end(challenge);
      return true;
    }
    sendJson(res, 403, { error: 'Verification failed' });
    return true;
  }

  // Meta Cloud API POST incoming message
  if (url.pathname === '/api/whatsapp/webhook' && req.method === 'POST') {
    const body = await readJson(req);
    const msg = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg) {
      sendJson(res, 200, { ok: true, ignored: true });
      return true;
    }
    const from = msg.from || 'whatsapp_user';
    const text = msg.text?.body || msg.image?.caption || '';
    const out = await processWhatsAppTurn({ apiKey, text, from });
    sendJson(res, 200, out);
    return true;
  }

  // In-app WhatsApp Live Bridge / Simulator (supports text, voice audioBase64, doc imageBase64!)
  if (url.pathname === '/api/whatsapp/send' && req.method === 'POST') {
    const body = await readJson(req);
    const tenantId = getTenantId(req);
    const out = await processWhatsAppTurn({
      apiKey,
      text: body.text,
      audioBase64: body.audioBase64,
      audioMime: body.audioMime,
      imageBase64: body.imageBase64,
      from: body.from || 'owner',
      language: body.language || 'en-IN',
      tenantId,
    });
    sendJson(res, 200, out);
    return true;
  }

  if (url.pathname === '/api/whatsapp/status' && req.method === 'GET') {
    sendJson(res, 200, {
      webhookPath: '/api/whatsapp/webhook',
      metaConfigured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      simulatorReady: true,
    });
    return true;
  }

  return false;
}
