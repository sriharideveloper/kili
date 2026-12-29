import { isSarvamTtsLanguage, type CoachProfile } from '../data/coachProfiles';
import type { CoachMessage, FramingCheck, LanguageCode, PoseEvaluation, StanceDefinition } from '../types';

export interface ServerStatus {
  ok: boolean;
  sarvamConfigured: boolean;
  models: { chat: string; tts: string; stt: string };
  trial?: {
    active: boolean;
    daysLeft: number;
    endsAt: string;
    dailyLimit: number;
  };
  simli?: {
    configured: boolean;
    byokOnly?: boolean;
    hasFemaleFace: boolean;
    hasMaleFace: boolean;
    defaultFaceFemale?: string;
    defaultFaceMale?: string;
  };
}

export type VoiceCommand =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'check' }
  | { type: 'hold' }
  | { type: 'reset' }
  | { type: 'language'; language: LanguageCode }
  | { type: 'unknown'; transcript: string };

const BYOK_STORAGE_KEY = 'kili_sarvam_key_session';

// Persistent unlocked audio engines so Bulbul v3 never gets silently blocked
let sharedAudioCtx: AudioContext | null = null;
let sharedSource: AudioBufferSourceNode | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let speechEpoch = 0;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function stopSharedPlayback(): void {
  if (sharedSource) {
    try {
      sharedSource.onended = null;
      sharedSource.stop();
      sharedSource.disconnect();
    } catch {
      // already ended
    }
    sharedSource = null;
  }
  if (sharedAudioEl) {
    sharedAudioEl.onended = null;
    sharedAudioEl.onerror = null;
    sharedAudioEl.pause();
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Unlocks Web Audio, HTMLAudioElement, and Web Speech API inside a direct user click gesture
 * so Chrome, Safari, Edge, and mobile browsers allow subsequent Bulbul v3 cues aloud.
 */
export function unlockVoiceAudio(): void {
  try {
    const ctx = ensureAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.preload = 'auto';
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Non-fatal
  }
}

export function getSessionApiKey(): string {
  try {
    return sessionStorage.getItem(BYOK_STORAGE_KEY) || localStorage.getItem(BYOK_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed);
      localStorage.setItem(BYOK_STORAGE_KEY, trimmed);
    } else {
      sessionStorage.removeItem(BYOK_STORAGE_KEY);
      localStorage.removeItem(BYOK_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const key = getSessionApiKey();
  if (key) headers['x-sarvam-key'] = key;
  return headers;
}

export async function fetchServerStatus(): Promise<ServerStatus> {
  try {
    const res = await fetch('/api/health', { headers: authHeaders() });
    if (!res.ok) throw new Error('Health check failed');
    return (await res.json()) as ServerStatus;
  } catch {
    return {
      ok: false,
      sarvamConfigured: false,
      models: { chat: 'sarvam-105b-conversations', tts: 'bulbul:v3', stt: 'saaras:v4' },
    };
  }
}

/**
 * Sarvam 105B-conversations ("The Gurukkal") live coaching call grounded in joint angles.
 */
export async function requestGurukkalCue(params: {
  stance: StanceDefinition;
  evaluation: PoseEvaluation | null;
  language: LanguageCode;
  trigger: 'error' | 'praise' | 'check' | 'question' | 'framing';
  question?: string;
  history?: CoachMessage[];
  scoreDelta?: number | null;
  framing?: FramingCheck | null;
  coach?: CoachProfile;
  imageBase64?: string | null;
  useServer?: boolean;
}): Promise<{ cue: string; source: 'sarvam-105b' | 'sarvam-vision' | 'local'; usedVision?: boolean }> {
  const {
    stance,
    evaluation,
    language,
    trigger,
    question,
    history,
    scoreDelta,
    framing,
    coach,
    imageBase64,
    useServer = true,
  } = params;

  const locKey = language === 'ml-IN' || language === 'hi-IN' ? language : 'en-IN';
  const localFallback =
    trigger === 'framing' && framing
      ? framing.spokenGuidance[locKey]
      : trigger === 'praise'
        ? stance.localized[locKey].praise
        : evaluation?.worstMetric
          ? evaluation.worstMetric.fallbackCue[locKey]
          : stance.localized[locKey].cueHint;

  if (!useServer) {
    return { cue: localFallback, source: 'local' };
  }

  try {
    const payload = {
      moduleId: stance.moduleId,
      coachName: coach?.name || 'Kili',
      coachGender: coach?.gender || 'male',
      coachPersonality: coach?.personality || 'traditional',
      stanceName: stance.name,
      score: evaluation?.score ?? 0,
      scoreDelta: scoreDelta ?? null,
      trackingMode: evaluation?.trackingMode ?? framing?.trackingMode ?? 'full',
      viewAngle: evaluation?.viewAngle ?? 'front',
      framingIssue: framing?.issue ?? 'none',
      missingParts: framing?.missingParts ?? [],
      language,
      trigger,
      question,
      history: (history ?? []).slice(-4),
      imageBase64: imageBase64 || undefined,
      worstMetric: evaluation?.worstMetric
        ? {
            joint: evaluation.worstMetric.label,
            actual:
              evaluation.worstMetric.unit === 'deg'
                ? `${Math.round(evaluation.worstMetric.actual)}°`
                : `${evaluation.worstMetric.actual.toFixed(2)}x`,
            target:
              evaluation.worstMetric.unit === 'deg'
                ? `${Math.round(evaluation.worstMetric.target)}°`
                : `${evaluation.worstMetric.target.toFixed(2)}x`,
            direction: evaluation.worstMetric.direction,
          }
        : null,
      metrics: (evaluation?.metrics ?? []).map((m) => ({
        joint: m.label,
        actual: m.unit === 'deg' ? `${Math.round(m.actual)}°` : `${m.actual.toFixed(2)}x`,
        target: m.unit === 'deg' ? `${Math.round(m.target)}°` : `${m.target.toFixed(2)}x`,
        status: m.direction,
      })),
    };

    const res = await fetch('/api/coach', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });

    if (!res.ok) return { cue: localFallback, source: 'local' };

    const data = (await res.json()) as { cue?: string; usedVision?: boolean };
    if (data.cue && data.cue.trim().length > 0) {
      return {
        cue: data.cue.trim(),
        source: data.usedVision ? 'sarvam-vision' : 'sarvam-105b',
        usedVision: Boolean(data.usedVision),
      };
    }
    return { cue: localFallback, source: 'local' };
  } catch {
    return { cue: localFallback, source: 'local' };
  }
}

/**
 * Bulbul v3 TTS playback via persistent unlocked AudioContext + HTMLAudioElement / Web Speech fallbacks.
 */
export async function speakCue(params: {
  text: string;
  language: LanguageCode;
  speaker?: string;
  muted: boolean;
  useServer?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onSource?: (source: 'bulbul' | 'browser' | 'silent') => void;
  onBlocked?: () => void;
  onAudioBytes?: (wavBytes: Uint8Array) => Promise<boolean>;
}): Promise<() => void> {
  const { text, language, speaker, muted, useServer = true, onStart, onEnd, onSource, onBlocked, onAudioBytes } = params;
  const myEpoch = ++speechEpoch;

  if (muted || !text.trim()) {
    onSource?.('silent');
    onStart?.();
    const timer = window.setTimeout(() => {
      if (myEpoch === speechEpoch) onEnd?.();
    }, Math.min(3400, Math.max(1600, text.length * 46)));
    return () => {
      window.clearTimeout(timer);
      if (myEpoch === speechEpoch) {
        speechEpoch++;
        onEnd?.();
      }
    };
  }

  stopSharedPlayback();
  let finished = false;
  let objectUrl: string | null = null;

  const cleanupUrl = () => {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanupUrl();
    if (myEpoch === speechEpoch) onEnd?.();
  };

  const stop = () => {
    if (myEpoch === speechEpoch) {
      speechEpoch++;
      stopSharedPlayback();
    }
    finish();
  };

  const fallbackSpeak = () => {
    if (finished || myEpoch !== speechEpoch) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = language;
        utter.rate = 0.96;
        utter.volume = 1.0;
        const voices = window.speechSynthesis.getVoices();
        const exact = voices.find((v) => v.lang.toLowerCase().startsWith(language.toLowerCase()));
        const base = voices.find((v) =>
          v.lang.toLowerCase().startsWith(language.split('-')[0].toLowerCase()),
        );
        if (exact || base) utter.voice = exact || base || null;
        utter.onstart = () => {
          if (myEpoch === speechEpoch) {
            onSource?.('browser');
            onStart?.();
          }
        };
        utter.onend = () => finish();
        utter.onerror = () => finish();
        window.speechSynthesis.speak(utter);
        return;
      } catch {
        // silent caption fallback
      }
    }
    onSource?.('silent');
    onStart?.();
    window.setTimeout(finish, Math.min(3400, Math.max(1800, text.length * 46)));
  };

  if (useServer && isSarvamTtsLanguage(language)) {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ text, language, speaker }),
      });

      if (finished || myEpoch !== speechEpoch) return stop;

      if (res.ok) {
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64) {
          const binary = atob(data.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

          // Route exact Bulbul v3 WAV bytes to live WebRTC lip-sync avatar (Simli) when connected!
          if (onAudioBytes) {
            const routed = await onAudioBytes(bytes);
            if (routed) {
              if (myEpoch === speechEpoch) {
                onSource?.('bulbul');
                onStart?.();
              }
              return stop;
            }
          }

          const ctx = ensureAudioContext();
          if (ctx) {
            try {
              if (ctx.state === 'suspended') {
                await Promise.race([
                  ctx.resume(),
                  new Promise((resolve) => window.setTimeout(resolve, 450)),
                ]);
              }
              if (ctx.state === 'running') {
                const decoded = await ctx.decodeAudioData(bytes.slice(0).buffer);
                if (finished || myEpoch !== speechEpoch) return stop;
                const src = ctx.createBufferSource();
                src.buffer = decoded;
                src.connect(ctx.destination);
                sharedSource = src;
                src.onended = () => {
                  if (sharedSource === src) sharedSource = null;
                  finish();
                };
                onSource?.('bulbul');
                onStart?.();
                src.start(0);
                return stop;
              }
            } catch {
              // Fall through to HTMLAudioElement
            }
          }

          if (!sharedAudioEl) sharedAudioEl = new Audio();
          const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
          objectUrl = URL.createObjectURL(blob);
          sharedAudioEl.src = objectUrl;
          sharedAudioEl.volume = 1.0;
          sharedAudioEl.onplay = () => {
            if (myEpoch === speechEpoch) {
              onSource?.('bulbul');
              onStart?.();
            }
          };
          sharedAudioEl.onended = () => finish();
          sharedAudioEl.onerror = () => {
            cleanupUrl();
            fallbackSpeak();
          };
          try {
            await sharedAudioEl.play();
            return stop;
          } catch {
            cleanupUrl();
            onBlocked?.();
            fallbackSpeak();
            return stop;
          }
        }
      }
    } catch {
      // fall through
    }
  }

  fallbackSpeak();
  return stop;
}

/**
 * Saaras v4 STT audio upload -> transcript.
 */
export async function transcribeWithSaaras(
  audioBlob: Blob,
  language: LanguageCode,
): Promise<{ transcript: string; source: 'saaras' } | null> {
  try {
    const form = new FormData();
    const ext = audioBlob.type.includes('wav')
      ? 'wav'
      : audioBlob.type.includes('mp4')
        ? 'm4a'
        : audioBlob.type.includes('ogg')
          ? 'ogg'
          : 'webm';
    form.append('file', audioBlob, `command.${ext}`);
    form.append('mode', 'codemix');
    form.append('language_code', language);

    const res = await fetch('/api/stt', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: form,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { transcript?: string };
    return data.transcript ? { transcript: data.transcript, source: 'saaras' } : null;
  } catch {
    return null;
  }
}

/**
 * Maps hands-free voice transcripts (English, Malayalam, Hindi) into actions.
 */
export interface ScreenVerdict {
  status: 'on_task' | 'distracted' | 'blank_stuck';
  confidence: number;
  probabilities: Record<string, number>;
  hasProgress: boolean;
  source: 'clef' | 'local';
}

export async function analyzeScreenWithClef(params: {
  imageBase64: string;
  task: string;
  currentStep: string;
  useServer: boolean;
}): Promise<ScreenVerdict | null> {
  if (!params.useServer || !params.imageBase64) return null;
  try {
    const res = await fetch('/api/screen', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        imageBase64: params.imageBase64,
        task: params.task,
        currentStep: params.currentStep,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ScreenVerdict>;
    return {
      status: data.status || 'on_task',
      confidence: Number(data.confidence ?? 0),
      probabilities: data.probabilities || {},
      hasProgress: Boolean(data.hasProgress),
      source: 'clef',
    };
  } catch {
    return null;
  }
}

export function parseVoiceCommand(raw: string): VoiceCommand {
  const t = raw.trim().toLowerCase();
  if (!t) return { type: 'unknown', transcript: raw };

  if (t.includes('malayalam') || t.includes('മലയാളം') || t.includes('मलयालम')) {
    return { type: 'language', language: 'ml-IN' };
  }
  if (t.includes('hindi') || t.includes('हिन्दी') || t.includes('हिंदी') || t.includes('ഹിന്ദി')) {
    return { type: 'language', language: 'hi-IN' };
  }
  if (t.includes('english') || t.includes('ഇംഗ്ലീഷ്') || t.includes('अंग्रेजी')) {
    return { type: 'language', language: 'en-IN' };
  }

  if (t.includes('next') || t.includes('skip') || t.includes('അടുത്ത') || t.includes('अगला') || t.includes('आगे')) {
    return { type: 'next' };
  }
  if (t.includes('prev') || t.includes('go back') || t.includes('മുൻ') || t.includes('पिछला')) {
    return { type: 'prev' };
  }
  if (
    t.includes('check') ||
    t.includes('form') ||
    t.includes('coach') ||
    t.includes('feedback') ||
    t.includes('നോക്കൂ') ||
    t.includes('പരിശോധി') ||
    t.includes('जांच') ||
    t.includes('चेक')
  ) {
    return { type: 'check' };
  }
  if (t.includes('hold') || t.includes('pause') || t.includes('നിർത്തൂ') || t.includes('रुक')) {
    return { type: 'hold' };
  }
  if (t.includes('reset') || t.includes('restart') || t.includes('വീണ്ടും') || t.includes('दोबारा')) {
    return { type: 'reset' };
  }

  return { type: 'unknown', transcript: raw };
}
