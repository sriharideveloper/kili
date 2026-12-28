import { getSessionApiKey } from './sarvam';
import type { LanguageCode } from '../types';

export type SkydiveMode = 'guide' | 'control';
export type ModelSpeed = 'fastest' | 'deep';
export type MouseSpeed = 'slow' | 'normal' | 'fast';

export interface SkydiveOverlayItem {
  type: 'box' | 'circle' | 'arrow' | 'label' | 'ripple' | 'path';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  toX?: number;
  toY?: number;
  points?: Array<{ x: number; y: number }>;
  color: string;
  label?: string;
}

export interface SkydiveCursor {
  x: number;
  y: number;
  label?: string;
}

export interface FocusBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeatmapCell {
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
  p: number;
}

export interface ClefTelemetry {
  ok: boolean;
  model: 'clef';
  latencyMs: number;
  stage2LatencyMs?: number;
  guardLatencyMs?: number;
  screenType?: string;
  screenConfidence?: number;
  riskLevel?: 'safe' | 'confirm_needed' | 'blocked';
  riskConfidence?: number;
  riskProbabilities?: Record<string, number>;
  progressSignal?: 'advancing' | 'uncertain' | 'stalled';
  progressConfidence?: number;
  heatmap?: HeatmapCell[];
  bestCell?: { col: number; row: number; score: number; x: number; y: number };
  targetPoint?: { x: number; y: number; refined: boolean; source: string };
}

export interface PendingApproval {
  actions: Array<Record<string, unknown>>;
  riskLevel: 'confirm_needed' | 'blocked';
  confidence: number;
  probabilities: Record<string, number>;
  summary: string;
  mouseSpeed: MouseSpeed;
}

export interface ExecutedAction {
  ok: boolean;
  action?: string;
  dryRun?: boolean;
  skipped?: boolean;
  signature?: string;
  summary: string;
  previewUrl?: string;
  target?: string;
  filename?: string;
}

export interface SkydiveStepResponse {
  thought: string;
  spoken: string;
  status: 'acting' | 'guiding' | 'done' | 'need_info' | 'approval_required';
  overlays: SkydiveOverlayItem[];
  cursor: SkydiveCursor | null;
  actions: Array<Record<string, unknown>>;
  pendingApproval?: PendingApproval;
  executed: ExecutedAction[];
  newSignatures?: string[];
  model: string;
  nextModelSpeed?: ModelSpeed;
  escalatedFrom?: ModelSpeed | null;
  plannerLatencyMs?: number;
  latencyMs: number;
  screenshot: string;
  screenWidth?: number;
  screenHeight?: number;
  clef?: ClefTelemetry | null;
  error?: string;
}

export interface SkydiveHealth {
  ok: boolean;
  serverOnly?: boolean;
  pureSarvam?: boolean;
  sarvamConfigured: boolean;
  models: {
    chat: string;
    prism?: string;
    clef?: string;
    tts: string;
    stt: string;
    speakers?: string[];
    vision?: Record<ModelSpeed, { id: string; label: string; tier: number }>;
  };
  desktop?: {
    platform: string;
    desktopControlAvailable: boolean;
    overlayRunning: boolean;
    error?: string | null;
  };
}

export interface SkydiveIntentResult {
  intent:
    | 'stop_abort'
    | 'pause_wait'
    | 'resume_continue'
    | 'reiterate_refine'
    | 'redirect_task'
    | 'ask_question'
    | 'new_command';
  confidence: number;
  probabilities: Record<string, number>;
  latencyMs?: number;
  source: string;
  error?: string;
}

export interface JobMilestone {
  id: string;
  title: string;
  tool: string;
  status: 'pending' | 'active' | 'done' | 'skipped' | 'paused';
  artifact?: string;
  previewUrl?: string;
}

export interface JobRolePack {
  id: string;
  role: string;
  tagline: string;
  defaultGoal: string;
}

export interface WorkspaceArtifact {
  name: string;
  size: number;
  mtime: number;
  previewUrl: string;
}

export interface CompiledPlaybook {
  id: string;
  title: string;
  description: string;
  goalTemplate: string;
  mode: SkydiveMode;
  createdAt: number;
  compiledBy?: string;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const key = getSessionApiKey();
  if (key) headers['x-sarvam-key'] = key;
  return headers;
}

export async function fetchSkydiveHealth(): Promise<SkydiveHealth> {
  try {
    const res = await fetch('/api/health', { headers: authHeaders() });
    if (!res.ok) throw new Error('Health failed');
    return (await res.json()) as SkydiveHealth;
  } catch {
    return {
      ok: false,
      serverOnly: true,
      pureSarvam: true,
      sarvamConfigured: false,
      models: { chat: 'sarvam-105b-conversations', prism: 'sarvam-prism', clef: 'clef', tts: 'bulbul:v3', stt: 'saaras:v4' },
    };
  }
}

export async function captureNativeDesktop(opts?: { skipIfUnchanged?: boolean }): Promise<{
  ok: boolean;
  unchanged?: boolean;
  dataUrl: string;
  imageBase64: string;
  screenWidth: number;
  screenHeight: number;
  cursor?: { nx: number; ny: number };
} | null> {
  try {
    const res = await fetch('/api/skydive/capture', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ skipIfUnchanged: Boolean(opts?.skipIfUnchanged) }),
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      ok: boolean;
      unchanged?: boolean;
      dataUrl: string;
      imageBase64: string;
      screenWidth: number;
      screenHeight: number;
      cursor?: { nx: number; ny: number };
    };
  } catch {
    return null;
  }
}

export async function executeSkydiveStep(params: {
  goal: string;
  imageBase64?: string;
  history: Array<{ thought: string; summary: string }>;
  mode: SkydiveMode;
  modelSpeed: ModelSpeed;
  mouseSpeed: MouseSpeed;
  showOverlay: boolean;
  safetyGate: boolean;
  autoEscalate: boolean;
  focusBox?: FocusBox | null;
  completedMilestones?: string[];
  activeMilestone?: string;
  steeringNote?: string;
  completedSignatures?: string[];
  isReiterate?: boolean;
  existingArtifact?: string;
  language: LanguageCode;
  stepIndex: number;
  maxSteps: number;
  signal?: AbortSignal;
}): Promise<SkydiveStepResponse> {
  const { signal, ...body } = params;
  const res = await fetch('/api/skydive/step', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as SkydiveStepResponse;
  if (!res.ok) {
    throw new Error(data.error || `Server model error (${res.status})`);
  }
  return data;
}

export async function executeApprovedActions(params: {
  actions: Array<Record<string, unknown>>;
  mouseSpeed: MouseSpeed;
}): Promise<{ ok: boolean; executed: ExecutedAction[]; sawDone?: boolean }> {
  const res = await fetch('/api/skydive/execute-approved', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error('Could not execute approved action');
  return (await res.json()) as { ok: boolean; executed: ExecutedAction[]; sawDone?: boolean };
}

export async function classifyVoiceIntent(params: {
  utterance: string;
  activeGoal: string;
  isRunning: boolean;
}): Promise<SkydiveIntentResult> {
  const res = await fetch('/api/skydive/intent', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as SkydiveIntentResult;
  if (!res.ok) {
    throw new Error(data.error || 'Sarvam Prism intent call failed');
  }
  return data;
}

export async function planJobWorkflow(params: {
  goal: string;
  role?: string;
}): Promise<{ title: string; milestones: JobMilestone[]; model: string; latencyMs: number }> {
  const res = await fetch('/api/skydive/plan-job', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not plan job');
  return data;
}

export async function fetchJobsAndWorkspace(): Promise<{
  roles: JobRolePack[];
  files: WorkspaceArtifact[];
}> {
  try {
    const res = await fetch('/api/skydive/jobs', { headers: authHeaders() });
    if (!res.ok) return { roles: [], files: [] };
    return (await res.json()) as { roles: JobRolePack[]; files: WorkspaceArtifact[] };
  } catch {
    return { roles: [], files: [] };
  }
}

export async function compileRunPlaybook(params: {
  goal: string;
  steps: Array<{ thought: string; summary: string }>;
}): Promise<{
  title: string;
  description: string;
  goalTemplate: string;
  mode: SkydiveMode;
  model: string;
  latencyMs: number;
}> {
  const res = await fetch('/api/skydive/playbook/compile', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Playbook compile failed');
  return data;
}

export async function sendDesktopOverlay(payload: {
  clear?: boolean;
  statusOnly?: boolean;
  active?: boolean;
  statusText?: string;
  overlays?: SkydiveOverlayItem[];
  cursor?: SkydiveCursor | null;
  ttlSeconds?: number;
}): Promise<void> {
  try {
    await fetch('/api/skydive/overlay', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
  } catch {
    // non-fatal
  }
}

export async function emergencyStop(): Promise<void> {
  try {
    await fetch('/api/skydive/action', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action: 'stop' }),
    });
  } catch {
    // non-fatal
  }
}
