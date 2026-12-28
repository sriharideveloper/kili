import type { LanguageCode } from '../types';
import type { BusinessProfile } from './business';
import { getActiveCompanyId } from './dbClient';
import { getSessionApiKey } from './sarvam';

export type PulseRecord = Record<string, string | number>;

export interface PulseFlaw {
  key?: string;
  title: string;
  stream: 'RECORDS' | 'CASHFLOW' | 'MARGIN' | 'CCTV' | 'SCOPE' | string;
  severity: 'HIGH' | 'MED' | 'LOW' | string;
  rupeeImpact: string;
  evidence: string;
  fixAction: string;
  whatsappDraft?: string;
  emailSubject?: string;
  emailBody?: string;
}

export interface PulseScanResult {
  ok: boolean;
  pulseHeadline: string;
  spokenBrief: string;
  shopStatus: 'HEALTHY' | 'WATCH' | 'ALERT' | string;
  directAnswer: string;
  nextMove: string;
  flaws: PulseFlaw[];
  ledgerMetrics?: {
    revenue: number;
    cost: number;
    net?: number;
    overdueTotal: number;
    overdueCount: number;
    anomalyCount: number;
  };
  rowCount: number;
  prism: {
    model: string;
    healthPct: number;
    bleedRiskPct: number;
    urgencyPct: number;
    topFocus: string;
    focusConfidence: number;
  } | null;
  camClef: {
    model: string;
    state: string;
    confidence: number;
    needsAttentionPct: number;
  } | null;
  camObservation: string | null;
  hasCamera: boolean;
  cached?: boolean;
  tokensSaved?: number;
  promptTokens?: number;
  completionTokens?: number;
  model?: string;
  latencyMs?: number;
  error?: string;
}

export interface PulseDatasetPreset {
  id: string;
  label: string;
  badge: string;
  businessName: string;
  industry: string;
  policy: string;
  records: PulseRecord[];
  quickPrompts: string[];
}

export const PULSE_PRESETS: PulseDatasetPreset[] = [
  {
    id: 'roastery-shop',
    label: 'Retail / Cafe Shop',
    badge: '10 live rows',
    businessName: 'Malabar Roast & Co.',
    industry: 'Specialty Cafe, Roastery & Gifting',
    policy: 'Net-15 B2B terms, min 28% SKU margin, waste under ₹1,500/wk',
    records: [
      { item: 'Zenith Hospitality (INV-118)', type: 'invoice', amount: 185000, cost: 112000, status: 'overdue', days_due: 42, waste: 0 },
      { item: 'Cafe Bloom Koramangala (INV-124)', type: 'invoice', amount: 48500, cost: 31000, status: 'overdue', days_due: 26, waste: 0 },
      { item: 'Cold Brew 250ml Can (SKU-04)', type: 'sku', amount: 92000, cost: 81800, status: 'paid', days_due: 0, waste: 6400 },
      { item: 'Estate Pour-Over 250g', type: 'sku', amount: 164000, cost: 92000, status: 'paid', days_due: 0, waste: 1100 },
      { item: 'Milk & Pastry Counter', type: 'daily_ops', amount: 74000, cost: 52500, status: 'paid', days_due: 0, waste: 9200 },
      { item: 'Ahmedabad PackPro Boxes', type: 'vendor', amount: 0, cost: 64310, status: 'pending', days_due: 0, waste: 0 },
      { item: 'Corporate Diwali Hampers', type: 'b2b_order', amount: 240000, cost: 148000, status: 'paid', days_due: 0, waste: 2800 },
      { item: 'Swiggy Channel (after 24% fee)', type: 'channel', amount: 88000, cost: 77400, status: 'paid', days_due: 0, waste: 0 },
      { item: 'Espresso Machine Descale', type: 'maintenance', amount: 0, cost: 8500, status: 'pending', days_due: 19, waste: 0 },
      { item: 'Subscription Club (Monthly)', type: 'recurring', amount: 132000, cost: 66000, status: 'paid', days_due: 0, waste: 0 },
    ],
    quickPrompts: [
      "How's my shop bleeding money today?",
      'Who owes me cash and what do I send?',
      'Which SKU or channel has the worst margin?',
    ],
  },
  {
    id: 'freelance-studio',
    label: 'Freelance / Agency',
    badge: '7 live projects',
    businessName: 'Studio Kili Digital',
    industry: 'Design, Web & Growth Freelance Studio',
    policy: '50% advance, Net-7 balance, max 10% scope buffer',
    records: [
      { project: 'NovaFin Landing Redesign', amount: 110000, cost: 42000, status: 'overdue', days_due: 31, est_hours: 40, actual_hours: 58 },
      { project: 'Kaveri Foods Shopify Fix', amount: 65000, cost: 24000, status: 'overdue', days_due: 19, est_hours: 22, actual_hours: 24 },
      { project: 'Apex Gym Monthly Retainer', amount: 45000, cost: 38500, status: 'paid', days_due: 0, est_hours: 25, actual_hours: 41 },
      { project: 'MedCare AI Brand Kit', amount: 85000, cost: 26000, status: 'paid', days_due: 0, est_hours: 30, actual_hours: 29 },
      { project: 'Veloce EV Pitch Deck', amount: 55000, cost: 18000, status: 'pending', days_due: 16, est_hours: 18, actual_hours: 27 },
      { project: 'Cloud SaaS Email Flows', amount: 38000, cost: 12000, status: 'paid', days_due: 0, est_hours: 14, actual_hours: 15 },
      { project: 'Unused SaaS Subscriptions', amount: 0, cost: 14200, status: 'paid', days_due: 0, waste: 14200 },
    ],
    quickPrompts: [
      'Which client is eating my hours for free?',
      'Chase my overdue invoices right now',
      'What should I drop or re-price this week?',
    ],
  },
];

/**
 * Tiny zero-dependency CSV parser supporting quoted fields & numbers.
 */
export function parseCsvToRecords(csvText: string): PulseRecord[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h, i) => h.replace(/^"|"$/g, '').trim() || `col_${i}`);
  return lines.slice(1, 201).map((line) => {
    const vals = splitLine(line);
    const obj: PulseRecord = {};
    headers.forEach((h, idx) => {
      const raw = (vals[idx] ?? '').replace(/^"|"$/g, '').trim();
      const num = Number(raw.replace(/[₹$,%\s,]/g, ''));
      obj[h] = raw !== '' && Number.isFinite(num) && /^-?[\d.,₹$%\s]+$/.test(raw) ? num : raw;
    });
    return obj;
  });
}

export function formatInrShort(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `${n < 0 ? '-' : ''}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${n < 0 ? '-' : ''}₹${Math.round(abs).toLocaleString('en-IN')}`;
  return `${n < 0 ? '-' : ''}₹${Math.round(abs)}`;
}

export async function scanPulse(params: {
  question: string;
  records: PulseRecord[];
  presetName: string;
  imageBase64?: string | null;
  language: LanguageCode;
  deep: boolean;
  businessProfile: BusinessProfile;
}): Promise<PulseScanResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-company-id': getActiveCompanyId() };
  const key = getSessionApiKey();
  if (key) headers['x-sarvam-key'] = key;

  try {
    const res = await fetch('/api/pulse/scan', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        question: params.question,
        records: params.records,
        presetName: params.presetName,
        imageBase64: params.imageBase64 || undefined,
        language: params.language,
        deep: params.deep,
        businessProfile: params.businessProfile,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<PulseScanResult> & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        pulseHeadline: 'Scan Failed',
        spokenBrief: data.error || 'Could not scan your business pulse.',
        shopStatus: 'WATCH',
        directAnswer: data.error || 'Check your Sarvam API key and retry.',
        nextMove: '',
        flaws: [],
        rowCount: params.records.length,
        prism: data.prism || null,
        camClef: data.camClef || null,
        camObservation: null,
        hasCamera: Boolean(params.imageBase64),
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      pulseHeadline: data.pulseHeadline || 'Live Business Pulse',
      spokenBrief: data.spokenBrief || data.pulseHeadline || 'Pulse ready.',
      shopStatus: data.shopStatus || 'WATCH',
      directAnswer: data.directAnswer || '',
      nextMove: data.nextMove || '',
      flaws: Array.isArray(data.flaws) ? data.flaws : [],
      ledgerMetrics: data.ledgerMetrics,
      rowCount: data.rowCount ?? params.records.length,
      prism: data.prism || null,
      camClef: data.camClef || null,
      camObservation: data.camObservation || null,
      hasCamera: Boolean(data.hasCamera),
      cached: Boolean(data.cached),
      tokensSaved: data.tokensSaved,
      promptTokens: data.promptTokens,
      completionTokens: data.completionTokens,
      model: data.model,
      latencyMs: data.latencyMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      pulseHeadline: 'Connection Error',
      spokenBrief: 'Could not reach kili server.',
      shopStatus: 'WATCH',
      directAnswer: msg,
      nextMove: '',
      flaws: [],
      rowCount: params.records.length,
      prism: null,
      camClef: null,
      camObservation: null,
      hasCamera: Boolean(params.imageBase64),
      error: msg,
    };
  }
}
