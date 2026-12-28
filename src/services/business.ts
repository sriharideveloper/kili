import type { LanguageCode } from '../types';
import { getSessionApiKey } from './sarvam';

export interface BusinessProfile {
  name: string;
  industry: string;
  tone: string;
  policy: string;
  assistantName?: string;
}

export interface BusinessTriage {
  model: string;
  category: 'collections' | 'customer_issue' | 'vendor_quote' | 'sales_lead' | 'operations' | string;
  categoryConfidence: number;
  urgencyScore: number;
  urgencyPct: number;
  revenueRiskPct: number;
  churnRiskPct: number;
}

export interface BusinessClefCheck {
  model: string;
  flag: 'clean' | 'hidden_cost' | 'escalation' | 'missing_info' | string;
  confidence: number;
}

export interface BusinessDeliverable {
  filename: string;
  previewUrl: string | null;
  summary: string;
  isCsv: boolean;
  content?: string;
}

export interface BusinessEmailDraft {
  to: string;
  subject: string;
  body: string;
}

export interface BusinessAnalysisResult {
  ok: boolean;
  headline: string;
  spokenBrief: string;
  moneyImpact: string;
  summary: string;
  redFlags: string[];
  nextSteps: string[];
  whatsappDraft: string;
  emailDraft: BusinessEmailDraft | null;
  deliverable: BusinessDeliverable | null;
  triage: BusinessTriage | null;
  clefCheck: BusinessClefCheck | null;
  extractedText?: string;
  thinking?: string;
  reasoningTokens?: number;
  model?: string;
  latencyMs?: number;
  error?: string;
}

export interface BusinessSample {
  id: string;
  tag: string;
  title: string;
  metric: string;
  prompt: string;
}

export const BUSINESS_PROFILE_KEY = 'kili_business_profile_v1';

export const DEFAULT_BUSINESS_PROFILE: BusinessProfile = {
  name: 'Malabar Roast & Co.',
  industry: 'D2C Specialty Coffee & Corporate Gifting',
  tone: 'firm yet polite',
  policy: 'Net-15 B2B terms, 18% GST extra on gifting kits, free replacement only for damaged parcels with unboxing photo within 48 hrs',
};

export function loadBusinessProfile(): BusinessProfile {
  try {
    const raw = localStorage.getItem(BUSINESS_PROFILE_KEY);
    if (!raw) return { ...DEFAULT_BUSINESS_PROFILE };
    const parsed = JSON.parse(raw) as Partial<BusinessProfile>;
    return {
      name: parsed.name?.trim() || DEFAULT_BUSINESS_PROFILE.name,
      industry: parsed.industry?.trim() || DEFAULT_BUSINESS_PROFILE.industry,
      tone: parsed.tone?.trim() || DEFAULT_BUSINESS_PROFILE.tone,
      policy: parsed.policy?.trim() || DEFAULT_BUSINESS_PROFILE.policy,
    };
  } catch {
    return { ...DEFAULT_BUSINESS_PROFILE };
  }
}

export function saveBusinessProfile(profile: BusinessProfile): void {
  try {
    localStorage.setItem(BUSINESS_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export const BUSINESS_SAMPLES: BusinessSample[] = [
  {
    id: 'overdue-b2b',
    tag: 'COLLECTIONS',
    title: 'Overdue Distributor Invoice',
    metric: '₹1.85L · 42d',
    prompt:
      'Invoice #MRC-2026-118 for ₹1,85,000 (incl. 18% GST) to Zenith Hospitality Distributors is 42 days overdue past Net-15 terms. Contact Mr. Rajesh Nair keeps saying "accounts will clear Friday" for 3 weeks. Draft a firm yet relationship-safe WhatsApp + email reminder proposing a clear payment schedule, flag cashflow/interest risk, and create a printable HTML Statement of Overdue Account reminder we can send as PDF.',
  },
  {
    id: 'vendor-compare',
    tag: 'PROCUREMENT',
    title: 'Compare 2 Packaging Quotes',
    metric: 'MOQ · GST',
    prompt:
      'Compare two kraft gift-box quotes for 1,000 units:\n1) Pune BoxCraft: ₹46/unit base, 18% GST, ₹6,500 freight, MOQ 500, 12-day lead time, 50% advance.\n2) Ahmedabad PackPro: ₹42/unit base, 18% GST, ₹11,800 freight, MOQ 1,000, 20-day lead time, 100% advance, ₹2,500 plate die charge one-time.\nCompute exact landed cost per unit incl. and excl. GST, break-even qty, flag hidden risks (like 100% advance!), write a crisp WhatsApp counter-offer to PackPro, and export a clean CSV comparison sheet.',
  },
  {
    id: 'd2c-refund',
    tag: 'RETENTION',
    title: 'Angry Refund & Review Threat',
    metric: '₹4.2K · Risk',
    prompt:
      'Customer Priya Mehta ordered 2 Diwali hampers worth ₹4,200 total (cost to us ₹2,150 + ₹280 shipping). One ceramic mug arrived cracked — she sent a photo 6 days after delivery (outside our 48-hour unboxing rule) and says: "Refund the full ₹4,200 right now or I am posting a 1-star Google review & Instagram reel tagging you." Protect margin AND save the relationship. Give a clear refund/replacement decision with ₹ margin math, ready-to-send WhatsApp + Gmail replies, and a short internal HTML recovery credit note.',
  },
  {
    id: 'corp-quote',
    tag: 'SALES LEAD',
    title: '120-Unit Corporate Gift Quote',
    metric: '₹1.44L · 10d',
    prompt:
      'Inbound lead from HR Head at FinBridge Tech Bengaluru (hr@finbridge.example): wants 120 customized onboarding coffee kits with logo sleeve delivered in 10 days. Max budget ₹1,200/unit ALL-INCLUSIVE (incl. 18% GST & delivery). Our COGS: coffee ₹340, French press ₹280, branded box & sleeve ₹95, packing/QC ₹35, local delivery ₹45/unit. Check exact GST split (base price vs 18% GST), unit margin, net profit, rush-timeline risks, write WhatsApp + email replies, and generate a polished print-ready HTML Quotation.',
  },
];

export async function analyzeBusinessTask(params: {
  input: string;
  imageBase64?: string | null;
  language: LanguageCode;
  deep: boolean;
  businessProfile: BusinessProfile;
}): Promise<BusinessAnalysisResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = getSessionApiKey();
  if (key) headers['x-sarvam-key'] = key;

  try {
    const res = await fetch('/api/business/analyze', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        input: params.input,
        imageBase64: params.imageBase64 || undefined,
        language: params.language,
        deep: params.deep,
        businessProfile: params.businessProfile,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<BusinessAnalysisResult> & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        headline: 'Analysis Failed',
        spokenBrief: data.error || 'Could not complete analysis.',
        moneyImpact: '',
        summary: data.error || 'Check your Sarvam API key or try again.',
        redFlags: [],
        nextSteps: [],
        whatsappDraft: '',
        emailDraft: null,
        deliverable: null,
        triage: data.triage || null,
        clefCheck: data.clefCheck || null,
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      headline: data.headline || 'Executive Brief',
      spokenBrief: data.spokenBrief || data.headline || 'Brief ready.',
      moneyImpact: data.moneyImpact || '',
      summary: data.summary || '',
      redFlags: Array.isArray(data.redFlags) ? data.redFlags : [],
      nextSteps: Array.isArray(data.nextSteps) ? data.nextSteps : [],
      whatsappDraft: data.whatsappDraft || '',
      emailDraft: data.emailDraft || null,
      deliverable: data.deliverable || null,
      triage: data.triage || null,
      clefCheck: data.clefCheck || null,
      extractedText: data.extractedText,
      thinking: data.thinking,
      reasoningTokens: data.reasoningTokens,
      model: data.model,
      latencyMs: data.latencyMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      headline: 'Connection Error',
      spokenBrief: 'Could not reach the kili server.',
      moneyImpact: '',
      summary: msg,
      redFlags: [],
      nextSteps: [],
      whatsappDraft: '',
      emailDraft: null,
      deliverable: null,
      triage: null,
      clefCheck: null,
      error: msg,
    };
  }
}

export function buildGmailDraftUrl(draft: BusinessEmailDraft): string {
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: draft.to || '',
    su: draft.subject || '',
    body: draft.body || '',
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function downloadDeliverable(deliv: BusinessDeliverable): void {
  if (!deliv.content) {
    if (deliv.previewUrl) window.open(deliv.previewUrl, '_blank', 'noreferrer');
    return;
  }
  const mime = deliv.isCsv ? 'text/csv;charset=utf-8' : 'text/html;charset=utf-8';
  const blob = new Blob([deliv.content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = deliv.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function previewDeliverable(deliv: BusinessDeliverable): void {
  if (deliv.previewUrl) {
    window.open(deliv.previewUrl, '_blank', 'noreferrer');
    return;
  }
  if (!deliv.content) return;
  if (deliv.isCsv) {
    downloadDeliverable(deliv);
    return;
  }
  const blob = new Blob([deliv.content], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Downscales an uploaded bill/screenshot/quote image to <= 960px JPEG q0.70
 * for fast Clef 27B + gemma4 perception with minimal token burn.
 */
export function readImageAsCompactJpeg(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
