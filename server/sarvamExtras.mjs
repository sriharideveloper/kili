/**
 * Additional Live Sarvam AI Product Integrations (server/sarvamExtras.mjs):
 *   1. Mayura / Sarvam Translate (`POST /translate`, model: `mayura:v1`)
 *   2. Dictate (`POST /v2/dictate`, Saaras v4 + Sarvam 105B filler-free dictation)
 *   3. Document AI (`POST /doc-ai/v1/job/parse` + status/results polling)
 *
 * Uses the exact same `SARVAM_API_KEY` (or user BYOK `x-sarvam-key` header).
 */

const SARVAM_BASE = 'https://api.sarvam.ai';

const ALLOWED_TRANSLATE_LANGS = new Set([
  'en-IN', 'hi-IN', 'ml-IN', 'ta-IN', 'te-IN', 'kn-IN',
  'bn-IN', 'mr-IN', 'gu-IN', 'pa-IN', 'od-IN', 'auto',
]);

/**
 * Mayura / Sarvam Translate: translates business briefs, GST notices, or customer reminders
 * across English + 10 Indian languages with colloquial tone.
 */
export async function handleTranslate({ apiKey, body }) {
  const input = String(body?.input || body?.text || '').trim().slice(0, 1000);
  if (!input) return { status: 400, payload: { error: 'Missing text to translate.' } };

  const source = ALLOWED_TRANSLATE_LANGS.has(body?.sourceLanguage) ? body.sourceLanguage : 'auto';
  const target = ALLOWED_TRANSLATE_LANGS.has(body?.targetLanguage) && body.targetLanguage !== 'auto'
    ? body.targetLanguage
    : 'hi-IN';
  const mode = ['formal', 'modern-colloquial', 'classic-colloquial', 'code-mixed'].includes(body?.mode)
    ? body.mode
    : 'modern-colloquial';

  const res = await fetch(`${SARVAM_BASE}/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-subscription-key': apiKey },
    body: JSON.stringify({
      input,
      source_language_code: source,
      target_language_code: target,
      model: 'mayura:v1',
      mode,
    }),
    signal: AbortSignal.timeout(12000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { status: res.status, payload: { error: data?.error?.message || data?.message || 'Mayura translate error' } };
  }
  return {
    status: 200,
    payload: {
      ok: true,
      translatedText: String(data?.translated_text || '').trim(),
      sourceLanguage: data?.source_language_code || source,
      targetLanguage: target,
      model: 'mayura:v1',
    },
  };
}

/**
 * Sarvam Dictate (`/v2/dictate`): turns casual voice clips into clean, filler-free text
 * (removes "um", "ah", stutters, restarts via Saaras v4 + fine-tuned Sarvam 105B).
 */
export async function handleDictate({ apiKey, contentType, bodyBuf }) {
  const incomingReq = new Request('http://localhost/dictate', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: bodyBuf,
  });
  const incomingForm = await incomingReq.formData();
  const audioFile = incomingForm.get('file');
  if (!audioFile || typeof audioFile === 'string') {
    return { status: 400, payload: { error: 'Missing audio file field.' } };
  }

  const rawLang = String(incomingForm.get('language_code') || 'auto').trim();
  const lang = ALLOWED_TRANSLATE_LANGS.has(rawLang) ? rawLang : 'auto';

  const outForm = new FormData();
  outForm.append('file', audioFile, audioFile.name || 'dictate.webm');
  outForm.append('language_code', lang);

  const res = await fetch(`${SARVAM_BASE}/v2/dictate`, {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey },
    body: outForm,
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      status: res.status,
      payload: {
        error: data?.error?.message || data?.message || 'Sarvam Dictate error',
        fallback: true,
      },
    };
  }
  const transcript = String(data?.text || data?.transcript || data?.output || '').trim();
  return {
    status: 200,
    payload: {
      ok: true,
      transcript,
      languageCode: data?.language_code || lang,
      model: 'sarvam-dictate-v2',
    },
  };
}

/**
 * Sarvam Document AI (`/doc-ai/v1/job/parse`): parses uploaded invoices, GST bills, or PDFs
 * into clean Markdown text & tables via async job submit + bounded polling.
 */
export async function handleDocAiParse({ apiKey, contentType, bodyBuf }) {
  const incomingReq = new Request('http://localhost/doc-ai', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: bodyBuf,
  });
  const incomingForm = await incomingReq.formData();
  const docFile = incomingForm.get('file');
  if (!docFile || typeof docFile === 'string') {
    return { status: 400, payload: { error: 'Missing invoice/document file.' } };
  }

  const rawLang = String(incomingForm.get('language') || 'en-IN').trim();
  const language = ALLOWED_TRANSLATE_LANGS.has(rawLang) && rawLang !== 'auto' ? rawLang : 'en-IN';
  const format = ['md', 'html', 'json'].includes(String(incomingForm.get('output_format') || ''))
    ? String(incomingForm.get('output_format'))
    : 'md';

  const outForm = new FormData();
  outForm.append('file', docFile, docFile.name || 'document.pdf');
  outForm.append('language', language);
  outForm.append('output_format', format);

  const submitRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/parse`, {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey },
    body: outForm,
    signal: AbortSignal.timeout(18000),
  });

  const submitData = await submitRes.json().catch(() => ({}));
  if (!submitRes.ok) {
    return {
      status: submitRes.status,
      payload: { error: submitData?.detail || submitData?.error?.message || 'Document AI submit failed' },
    };
  }

  const jobId = submitData?.job_id || submitData?.id;
  if (!jobId) {
    return { status: 502, payload: { error: 'Document AI did not return a job_id' } };
  }

  // Poll up to 14 times (~21s max) cleanly
  let jobStatus = submitData?.status || 'pending';
  for (let i = 0; i < 14; i++) {
    if (jobStatus === 'completed' || jobStatus === 'partially_completed') break;
    if (jobStatus === 'failed' || jobStatus === 'rejected') {
      return { status: 502, payload: { error: `Document AI job ${jobStatus}`, jobId } };
    }
    await new Promise((r) => setTimeout(r, 1500));
    const stRes = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`, {
      headers: { 'api-subscription-key': apiKey },
      signal: AbortSignal.timeout(8000),
    });
    const stData = await stRes.json().catch(() => ({}));
    jobStatus = stData?.status || jobStatus;
  }

  if (jobStatus !== 'completed' && jobStatus !== 'partially_completed') {
    return {
      status: 202,
      payload: { ok: true, pending: true, jobId, status: jobStatus, model: 'sarvam-doc-ai-v1' },
    };
  }

  const resResp = await fetch(`${SARVAM_BASE}/doc-ai/v1/job/${encodeURIComponent(jobId)}/results`, {
    headers: { 'api-subscription-key': apiKey },
    signal: AbortSignal.timeout(10000),
  });
  const resData = await resResp.json().catch(() => ({}));
  const extractedText =
    typeof resData?.markdown === 'string'
      ? resData.markdown
      : typeof resData?.content === 'string'
        ? resData.content
        : typeof resData?.text === 'string'
          ? resData.text
          : JSON.stringify(resData).slice(0, 3500);

  return {
    status: 200,
    payload: {
      ok: true,
      jobId,
      status: jobStatus,
      format,
      text: extractedText.slice(0, 4000),
      model: 'sarvam-doc-ai-v1',
    },
  };
}
