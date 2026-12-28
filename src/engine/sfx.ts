/**
 * Pure Web Audio API tactile game SFX (0 KB external assets!).
 * Plays thruster launch, ascending checkpoint chimes, Prism alert ping, and victory fanfare.
 */

let sfxCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sfxCtx || sfxCtx.state === 'closed') {
    sfxCtx = new Ctor();
  }
  if (sfxCtx.state === 'suspended') {
    void sfxCtx.resume().catch(() => {});
  }
  return sfxCtx;
}

function tone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'triangle',
  volume = 0.08,
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playDropLaunch(muted: boolean): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    // Rising retro-futuristic thruster whoosh
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.28);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.55);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);

    tone(ctx, 523.25, 0.12, 0.16, 'triangle', 0.06);
    tone(ctx, 783.99, 0.22, 0.22, 'triangle', 0.06);
  } catch {
    // ignore
  }
}

export function playCheckpointChime(stepIndex: number, muted: boolean): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const roots = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 ascending dopamine
    const base = roots[Math.min(2, Math.max(0, stepIndex))];
    tone(ctx, base, 0, 0.18, 'triangle', 0.09);
    tone(ctx, base * 1.5, 0.07, 0.28, 'sine', 0.07);
  } catch {
    // ignore
  }
}

export function playPrismAlert(muted: boolean): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    tone(ctx, 290, 0, 0.11, 'square', 0.045);
    tone(ctx, 210, 0.12, 0.18, 'square', 0.04);
  } catch {
    // ignore
  }
}

export function playSafeLandingFanfare(muted: boolean): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  try {
    tone(ctx, 523.25, 0.0, 0.35, 'triangle', 0.08);
    tone(ctx, 659.25, 0.09, 0.38, 'triangle', 0.08);
    tone(ctx, 783.99, 0.18, 0.42, 'triangle', 0.085);
    tone(ctx, 1046.5, 0.28, 0.72, 'sine', 0.095);
  } catch {
    // ignore
  }
}
