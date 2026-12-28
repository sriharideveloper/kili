import type { CoachProfile } from '../data/coachProfiles';
import type { CoachMessage, LanguageCode } from '../types';
import { getSessionApiKey } from './sarvam';

export type JarvisMood = 'warm' | 'excited' | 'focused' | 'alert';
export type JarvisBrainMode = 'auto' | 'deep' | 'fast';

export type JarvisActionType =
  | 'open_app'
  | 'open_url'
  | 'search_web'
  | 'open_in_ide'
  | 'draft_email'
  | 'write_code'
  | 'run_code'
  | 'draw_in_paint'
  | 'park_thought'
  | 'set_anchor'
  | 'anchor_done'
  | 'delegate_desktop'
  | 'booking_card'
  | 'none';

export interface JarvisPrismInfo {
  intent: string;
  confidence: number;
  probabilities: Record<string, number>;
  needsDeep?: boolean;
}

export interface JarvisToolTraceItem {
  tool: string;
  reason?: string;
  summary: string;
  ok: boolean;
  results?: Array<{ title: string; url: string; snippet: string }>;
}

export interface JarvisSkydiveCard {
  kind: 'skydive';
  title: string;
  priceGuide: string;
  dropZones: string[];
  checklist: string[];
  bookingUrl: string;
}

export interface JarvisExecResult {
  ok: boolean;
  summary: string;
  target?: string;
  previewUrl?: string;
  filename?: string;
  draft?: { to: string; subject: string; body: string };
  card?: JarvisSkydiveCard;
}

export interface PendingShellApproval {
  id: string;
  command: string;
  reason: string;
}

export interface JarvisResponse {
  ok: boolean;
  action: JarvisActionType;
  mood: JarvisMood;
  spoken: string;
  answer: string;
  note?: string;
  anchor?: string;
  desktopGoal?: string;
  pendingShellApproval?: PendingShellApproval;
  thinking?: string;
  reasoningTokens?: number;
  toolTrace?: JarvisToolTraceItem[];
  prism?: JarvisPrismInfo | null;
  result?: JarvisExecResult | null;
  usedVision?: boolean;
  model?: string;
  latencyMs?: number;
  offlineFallback?: boolean;
}

export async function sendJarvisMessage(params: {
  message: string;
  language: LanguageCode;
  coach: CoachProfile;
  brainMode: JarvisBrainMode;
  strictSafety?: boolean;
  autoScreen?: boolean;
  activeAnchor: string;
  parkingLot: string[];
  stats: { xp: number; streak: number; completed: number };
  history: CoachMessage[];
  imageBase64?: string | null;
  cameraBase64?: string | null;
}): Promise<JarvisResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = getSessionApiKey();
  if (key) headers['x-sarvam-key'] = key;

  try {
    const res = await fetch('/api/jarvis', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        message: params.message,
        language: params.language,
        coachName: params.coach.name,
        coachGender: params.coach.gender,
        coachPersonality: params.coach.personality,
        brainMode: params.brainMode,
        strictSafety: Boolean(params.strictSafety),
        autoScreen: params.autoScreen !== false,
        activeAnchor: params.activeAnchor,
        parkingLot: params.parkingLot,
        stats: params.stats,
        history: params.history.slice(-12),
        imageBase64: params.imageBase64 || undefined,
        cameraBase64: params.cameraBase64 || undefined,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as Partial<JarvisResponse>;
    const answer = data.answer?.trim() || data.spoken?.trim() || 'Got it — I am right here beside you.';
    return {
      ok: Boolean(data.ok ?? true),
      action: data.action || 'none',
      mood: data.mood || 'warm',
      spoken: data.spoken?.trim() || answer.slice(0, 180),
      answer,
      note: data.note,
      anchor: data.anchor,
      desktopGoal: data.desktopGoal,
      pendingShellApproval: data.pendingShellApproval,
      thinking: data.thinking,
      reasoningTokens: data.reasoningTokens,
      toolTrace: Array.isArray(data.toolTrace) ? data.toolTrace : [],
      prism: data.prism || null,
      result: data.result || null,
      usedVision: Boolean(data.usedVision),
      model: data.model,
      latencyMs: data.latencyMs,
    };
  } catch {
    const fallback =
      params.language === 'hi-IN'
        ? 'सर्वर अभी जुड़ नहीं पाया। एक मिनट बाद फिर कोशिश करें।'
        : params.language === 'ml-IN'
          ? 'സർവറുമായി ബന്ധപ്പെടാൻ കഴിഞ്ഞില്ല. ഒന്ന് വീണ്ടും ശ്രമിക്കൂ.'
          : 'I could not reach the local Jarvis server right now. Check the server and try again.';
    return {
      ok: false,
      action: 'none',
      mood: 'alert',
      spoken: fallback,
      answer: fallback,
      offlineFallback: true,
    };
  }
}

export async function submitShellApproval(approvalId: string, approved: boolean): Promise<{
  ok: boolean;
  skipped?: boolean;
  command?: string;
  stdout?: string;
  stderr?: string;
  summary: string;
}> {
  const res = await fetch('/api/jarvis/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvalId, approved }),
  });
  return (await res.json()) as {
    ok: boolean;
    skipped?: boolean;
    command?: string;
    stdout?: string;
    stderr?: string;
    summary: string;
  };
}

export interface AuditEntry {
  id: string;
  ts: number;
  tool: string;
  action: string;
  detail: string;
  risk: 'safe' | 'approved' | 'pending' | 'blocked' | 'skipped';
  ok: boolean;
  durationMs: number;
}

export async function fetchAuditLog(): Promise<AuditEntry[]> {
  try {
    const res = await fetch('/api/jarvis/audit');
    if (!res.ok) return [];
    const data = (await res.json()) as { entries?: AuditEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

export async function triggerGlobalStop(): Promise<void> {
  try {
    await fetch('/api/jarvis/stop', { method: 'POST' });
  } catch {
    // non-fatal
  }
}

export async function listWorkspaceItems(): Promise<Array<{ name: string; size: number; url: string }>> {
  try {
    const res = await fetch('/api/workspace');
    if (!res.ok) return [];
    const data = (await res.json()) as { files?: Array<{ name: string; size: number; url: string }> };
    return Array.isArray(data.files) ? data.files : [];
  } catch {
    return [];
  }
}
