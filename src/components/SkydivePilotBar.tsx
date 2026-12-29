import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionApiKey, transcribeWithSaaras } from '../services/sarvam';

interface LaneState {
  sense?: { ms: number; cdp: boolean; controls: number; elements: number; windowTitle: string };
  eyes?: { ms: number; text: string; ok: boolean };
  gate?: { ms: number; donePct: number; state: string; ok: boolean };
  plan?: { ms: number; model: string; ok: boolean; thought: string; fallback?: boolean };
  verify?: { execMs: number; totalStepMs: number; changed: boolean; dhashBits?: number };
  escalate?: { nextModel: string; reason: string };
}

interface ArtifactItem {
  kind: 'file' | 'email' | 'search' | 'memory';
  label: string;
  url?: string;
  detail?: string;
}

interface MissionState {
  steps: string[];
  activeIndex: number;
}

interface SkydivePilotBarProps {
  policy: 'guide' | 'ask' | 'act';
  onSpeak: (text: string) => void;
}

function authHdrs() {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const k = getSessionApiKey();
  if (k) h['x-sarvam-key'] = k;
  return h;
}

function shortModelName(model?: string) {
  if (!model) return 'plan';
  if (model.includes('deepseek')) return 'deepseek-int';
  if (model.includes('qwen38')) return 'qwen38';
  if (model.includes('glm5.3')) return 'glm5.3';
  if (model.includes('gemma4')) return 'gemma4';
  return model.slice(0, 14);
}

const QUICK_CHIPS = [
  { label: 'Inspect screen', prompt: 'What is on my screen right now? Summarize briefly.' },
  { label: 'Build GST sheet', prompt: 'Build a clean interactive HTML GST invoice calculator and open it.' },
  { label: 'Draft follow-up', prompt: 'Draft a polite payment follow-up email in Gmail for an overdue invoice.' },
];

/**
 * kili · TANDEM v2 — One-Box Simplicity, Hyperintelligent Parallel Brain:
 * Just type or speak. Automatically routes between instant screen Q&A, real file/email/research creation,
 * and multi-step CDP + Win32 desktop automation. Power telemetry stays tucked inside `Details`.
 */
export function SkydivePilotBar({ policy, onSpeak }: SkydivePilotBarProps) {
  const [cdpReady, setCdpReady] = useState(false);
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [recording, setRecording] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [status, setStatus] = useState('Ask, draft, build, or automate anything');
  const [answer, setAnswer] = useState<{ text: string; safetyState?: string } | null>(null);
  const [mission, setMission] = useState<MissionState | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [lanes, setLanes] = useState<LaneState>({});
  const [events, setEvents] = useState<string[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const spokeEyesRef = useRef(false);
  const lastEyesTextRef = useRef('');

  const checkCdp = useCallback(async () => {
    try {
      const res = await fetch('/api/skydive/cdp/status', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { cdp?: { available?: boolean } };
      setCdpReady(Boolean(data.cdp?.available));
    } catch {
      // ignore
    }
  }, []);

  const stopTandem = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setStatus('Stopped — controls released');
    void fetch('/api/jarvis/stop', { method: 'POST', credentials: 'include' }).catch(() => {});
  }, []);

  const stopMicTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    void checkCdp();
    return () => {
      abortRef.current?.abort();
      stopMicTracks();
    };
  }, [checkCdp, stopMicTracks]);

  useEffect(() => {
    if (!running) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        stopTandem();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, stopTandem]);

  const launchChrome = async () => {
    setStatus('Launching Debug Chrome…');
    try {
      const res = await fetch('/api/skydive/cdp/launch', {
        method: 'POST',
        credentials: 'include',
        headers: authHdrs(),
        body: JSON.stringify({ url: 'https://mail.google.com' }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; alreadyRunning?: boolean; error?: string };
      if (!data.ok) {
        setStatus(data.error || 'Could not launch Chrome');
        return;
      }
      setStatus(data.alreadyRunning ? 'Chrome already live' : 'Chrome ready on port 9222');
      window.setTimeout(() => void checkCdp(), 1600);
    } catch {
      setStatus('Network error launching Chrome');
    }
  };

  const runTandem = useCallback(async (overrideGoal?: string) => {
    const cleanGoal = (overrideGoal ?? goal).trim();
    if (!cleanGoal || running) return;
    if (overrideGoal) setGoal(overrideGoal);

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    spokeEyesRef.current = false;
    lastEyesTextRef.current = '';

    setRunning(true);
    setAnswer(null);
    setMission(null);
    setArtifacts([]);
    setLanes({});
    setEvents([]);
    setStatus('Looking at your screen…');

    const pushLog = (line: string) => {
      setEvents((prev) => [...prev.slice(-14), line]);
    };

    try {
      const res = await fetch('/api/skydive/tandem', {
        method: 'POST',
        credentials: 'include',
        headers: authHdrs(),
        signal: ctrl.signal,
        body: JSON.stringify({ goal: cleanGoal, policy, maxSteps: 12 }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setStatus(errData.error || `HTTP ${res.status}`);
        setRunning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let sawDone = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        let splitIdx = buf.indexOf('\n\n');
        while (splitIdx !== -1) {
          const rawFrame = buf.slice(0, splitIdx);
          buf = buf.slice(splitIdx + 2);
          splitIdx = buf.indexOf('\n\n');

          let evName = 'message';
          const dataLines: string[] = [];
          for (const line of rawFrame.split('\n')) {
            if (line.startsWith(':')) continue;
            if (line.startsWith('event:')) evName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (!dataLines.length) continue;

          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (evName === 'step_start') {
            const s = Number(payload.step || 1);
            if (s > 1) setStatus(`Working on step ${s}…`);
          } else if (evName === 'sense') {
            const ms = Number(payload.ms || 0);
            const cdp = Boolean(payload.cdp);
            const controls = Number(payload.controls || 0);
            const elements = Number(payload.elements || 0);
            const windowTitle = String(payload.windowTitle || '');
            setLanes((prev) => ({ ...prev, sense: { ms, cdp, controls, elements, windowTitle } }));
            pushLog(`sense ${ms}ms · ${cdp ? `CDP ${elements} el` : `UIA ${controls} ctrl`}`);
          } else if (evName === 'eyes') {
            const ms = Number(payload.ms || 0);
            const text = String(payload.text || '');
            const ok = Boolean(payload.ok);
            setLanes((prev) => ({ ...prev, eyes: { ms, text, ok } }));
            if (ok && text) {
              lastEyesTextRef.current = text;
              setStatus(text);
              pushLog(`eyes gemma4 ${ms}ms · ${text}`);
              if (!spokeEyesRef.current) {
                spokeEyesRef.current = true;
                onSpeak(text);
              }
            }
          } else if (evName === 'gate') {
            const ms = Number(payload.ms || 0);
            const donePct = Number(payload.donePct || 0);
            const state = String(payload.state || 'clear');
            const ok = Boolean(payload.ok);
            setLanes((prev) => ({ ...prev, gate: { ms, donePct, state, ok } }));
            if (ok) pushLog(`gate clef ${ms}ms · ${state} (${donePct}% done)`);
          } else if (evName === 'plan') {
            const ms = Number(payload.ms || 0);
            const model = String(payload.model || '');
            const ok = Boolean(payload.ok);
            const thought = String(payload.thought || '');
            const fallback = Boolean(payload.fallback);
            setLanes((prev) => ({ ...prev, plan: { ms, model, ok, thought, fallback } }));
            pushLog(`plan ${shortModelName(model)}${fallback ? ' (fb)' : ''} ${ms}ms · ${thought || (ok ? 'ok' : String(payload.error || 'parse miss'))}`);
          } else if (evName === 'mission') {
            const steps = Array.isArray(payload.steps) ? payload.steps.map(String) : [];
            const activeIndex = Number(payload.activeIndex || 0);
            if (steps.length) setMission({ steps, activeIndex });
          } else if (evName === 'answer') {
            const text = String(payload.text || '');
            const safetyState = String(payload.safetyState || 'clear');
            if (text) setAnswer({ text, safetyState });
          } else if (evName === 'artifact') {
            const item: ArtifactItem = {
              kind: (payload.kind as ArtifactItem['kind']) || 'file',
              label: String(payload.label || 'Output'),
              url: payload.url ? String(payload.url) : undefined,
              detail: payload.detail ? String(payload.detail) : undefined,
            };
            setArtifacts((prev) => [...prev.slice(-5), item]);
            pushLog(`artifact ${item.kind} · ${item.label}`);
          } else if (evName === 'cursor_plan') {
            const label = String(payload.label || payload.action || 'target');
            const next = String(payload.next || '');
            const line = next ? `Going to: ${label} · Next: ${next}` : `Going to: ${label}`;
            setStatus(line);
            pushLog(`cursor → ${label} (${payload.x},${payload.y})${next ? ` · next: ${next}` : ''}`);
          } else if (evName === 'exec') {
            const action = String(payload.action || '');
            const ok = Boolean(payload.ok);
            const detail = String(payload.detail || '');
            pushLog(`exec ${action} -> ${ok ? 'ok' : 'err'}${detail ? ` (${detail})` : ''}`);
          } else if (evName === 'verify') {
            const execMs = Number(payload.execMs || 0);
            const totalStepMs = Number(payload.totalStepMs || 0);
            const changed = Boolean(payload.changed);
            const dhashBits = typeof payload.dhashBits === 'number' ? payload.dhashBits : undefined;
            setLanes((prev) => ({ ...prev, verify: { execMs, totalStepMs, changed, dhashBits } }));
            pushLog(`verify ${changed ? 'Δ changed' : 'no-Δ'}${dhashBits !== undefined ? ` (${dhashBits}b)` : ''} · ${totalStepMs}ms`);
          } else if (evName === 'escalate') {
            const nextModel = String(payload.nextModel || 'deepseekv4.1-flash-1017-interactive');
            const reason = String(payload.reason || 'retry');
            setLanes((prev) => ({ ...prev, escalate: { nextModel, reason } }));
            setStatus('Rethinking a smarter route…');
            pushLog(`escalate → ${shortModelName(nextModel)} (${reason})`);
          } else if (evName === 'done') {
            sawDone = true;
            const msg = String(payload.message || 'Done.');
            const reason = String(payload.reason || 'completed');
            setStatus(msg);
            pushLog(`done (${reason}) · ${msg}`);
            if (msg && msg !== lastEyesTextRef.current) onSpeak(msg);
          }
        }
      }

      if (!sawDone && !ctrl.signal.aborted) {
        setStatus('Connection interrupted — try again.');
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setStatus(err instanceof Error ? err.message : 'Connection error');
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setRunning(false);
    }
  }, [goal, running, policy, onSpeak]);

  const toggleVoice = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        stopMicTracks();
        if (blob.size < 400) {
          setStatus('Did not catch that — try again.');
          return;
        }
        setStatus('Cleaning voice with Sarvam Dictate…');
        let text = '';
        try {
          const form = new FormData();
          form.append('file', blob, 'dictate.webm');
          form.append('language_code', 'auto');
          const dHdrs: Record<string, string> = {};
          const uk = getSessionApiKey();
          if (uk) dHdrs['x-sarvam-key'] = uk;
          const dRes = await fetch('/api/dictate', { method: 'POST', credentials: 'include', headers: dHdrs, body: form });
          if (dRes.ok) {
            const dData = (await dRes.json()) as { transcript?: string };
            text = dData.transcript?.trim() || '';
          }
        } catch {
          // graceful fallback to Saaras STT below
        }
        if (!text) {
          const sttRes = await transcribeWithSaaras(blob, 'en-IN');
          text = sttRes?.transcript?.trim() || '';
        }
        if (text) {
          setGoal(text);
          void runTandem(text);
        } else {
          setStatus('Could not transcribe — try typing or speaking clearly.');
        }
      };
      rec.start();
      setRecording(true);
      setStatus('Listening… tap mic again to run');
    } catch {
      setStatus('Microphone unavailable — type your request instead.');
      stopMicTracks();
    }
  };

  const badgeStyle = (active: boolean, warn?: boolean) => ({
    fontFamily: 'var(--mono)',
    fontSize: 9.5,
    padding: '2px 6px',
    borderRadius: 999,
    border: `1px solid ${warn ? '#c2410c' : active ? '#157a41' : 'var(--line, #d5d9d6)'}`,
    background: warn ? '#fff7ed' : active ? '#e7f4ec' : '#ffffff',
    color: warn ? '#9a3412' : active ? '#0e582e' : 'var(--i60)',
    whiteSpace: 'nowrap' as const,
  });

  return (
    <div className="rail-card" style={{ borderColor: '#157a41', background: '#f6f9f7', gap: 8 }}>
      {/* Clean minimal header */}
      <div className="rail-card-head">
        <span className="section-label">KILI · TANDEM</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={`win-dot ${running || cdpReady ? 'is-on' : ''}`}>
            {running ? 'Thinking' : recording ? 'Listening' : cdpReady ? 'Chrome Live' : policy.toUpperCase()}
          </span>
          <button
            type="button"
            className="btn-ghost-xs"
            style={{ fontSize: 10, padding: '2px 6px' }}
            onClick={() => setShowDetails((v) => !v)}
          >
            {showDetails ? 'Hide' : 'Details'}
          </button>
        </div>
      </div>

      {/* ONE effortless command bar: type OR speak */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          className="field-input"
          style={{ flex: 1, fontSize: 12.5, padding: '8px 10px', borderRadius: 10 }}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="Tell kili anything…"
          onKeyDown={(e) => { if (e.key === 'Enter') void runTandem(); }}
        />
        <button
          type="button"
          className="btn-ghost-xs"
          onClick={() => void toggleVoice()}
          disabled={running}
          title={recording ? 'Stop listening & run' : 'Speak in any Indian language'}
          style={{
            padding: '7px 9px',
            borderRadius: 10,
            borderColor: recording ? '#b42318' : undefined,
            background: recording ? '#fef3f2' : '#fff',
            color: recording ? '#b42318' : undefined,
          }}
        >
          {recording ? 'Stop' : 'Mic'}
        </button>
        {running ? (
          <button
            type="button"
            className="btn-primary-sm"
            style={{ background: '#b42318', borderColor: '#b42318', padding: '7px 12px', borderRadius: 10 }}
            onClick={stopTandem}
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary-sm"
            style={{ padding: '7px 12px', borderRadius: 10 }}
            disabled={!goal.trim()}
            onClick={() => void runTandem()}
          >
            Go
          </button>
        )}
      </div>

      {/* Clean one-line status */}
      <div style={{ fontSize: 11.5, color: 'var(--i60)', lineHeight: 1.35 }}>
        {status}
      </div>

      {/* Subtle one-tap starter chips when idle */}
      {!running && !answer && !mission && artifacts.length === 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="btn-ghost-xs"
              style={{ fontSize: 10.5, borderRadius: 999, background: '#fff' }}
              onClick={() => void runTandem(chip.prompt)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Rich direct Answer Card for screen Q&A */}
      {answer && (
        <div
          style={{
            fontSize: 12,
            lineHeight: 1.45,
            color: 'var(--ink)',
            background: '#fff',
            border: '1px solid #cfe0d6',
            borderRadius: 10,
            padding: '8px 10px',
            whiteSpace: 'pre-wrap',
          }}
        >
          {answer.text}
        </div>
      )}

      {/* Minimal live Mission Checklist for multi-step goals */}
      {mission && mission.steps.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5 }}>
          {mission.steps.map((s, idx) => {
            const done = idx < mission.activeIndex;
            const current = idx === mission.activeIndex && running;
            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  gap: 6,
                  alignItems: 'center',
                  color: done ? '#157a41' : current ? 'var(--ink)' : 'var(--i60)',
                  fontWeight: current ? 600 : 400,
                }}
              >
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                  {done ? '✓' : current ? '●' : '○'}
                </span>
                <span>{s}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Clickable Artifacts created by Tandem (files, email drafts, searches, memories) */}
      {artifacts.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {artifacts.map((art, i) =>
            art.url ? (
              <a
                key={i}
                href={art.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '4px 9px',
                  borderRadius: 999,
                  background: '#e7f4ec',
                  color: '#0e582e',
                  border: '1px solid #b7dcc5',
                  textDecoration: 'none',
                }}
              >
                {art.label} ↗
              </a>
            ) : (
              <span
                key={i}
                style={{
                  fontSize: 11,
                  padding: '4px 9px',
                  borderRadius: 999,
                  background: '#fff',
                  color: 'var(--ink)',
                  border: '1px solid #d7e2db',
                }}
              >
                {art.label}
              </span>
            ),
          )}
        </div>
      )}

      {/* Progressive Disclosure: Power telemetry & controls tucked cleanly inside Details */}
      {showDetails && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6, borderTop: '1px solid #dce6df' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn-ghost-xs" onClick={() => void launchChrome()}>
              {cdpReady ? 'Chrome Live' : 'Launch Debug Chrome'}
            </button>
            <button type="button" className="btn-ghost-xs" onClick={() => void checkCdp()}>
              Refresh CDP
            </button>
            <button
              type="button"
              className="btn-ghost-xs"
              disabled={running}
              onClick={() => void runTandem('Describe what is open on screen and do not click anything.')}
            >
              Safe Test
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {lanes.sense && <span style={badgeStyle(true)}>Sense {lanes.sense.ms}ms</span>}
            <span style={badgeStyle(Boolean(lanes.eyes?.ok))}>
              Eyes · gemma4{lanes.eyes ? ` ${lanes.eyes.ms}ms` : ''}
            </span>
            <span style={badgeStyle(Boolean(lanes.gate?.ok), lanes.gate?.state === 'popup_login' || lanes.gate?.state === 'error_dialog')}>
              Gate · clef{lanes.gate ? ` ${lanes.gate.ms}ms · ${lanes.gate.donePct}%` : ''}
            </span>
            <span style={badgeStyle(Boolean(lanes.plan?.ok))}>
              Plan · {shortModelName(lanes.plan?.model)}{lanes.plan ? ` ${lanes.plan.ms}ms` : ''}
            </span>
            {lanes.verify && (
              <span style={badgeStyle(lanes.verify.changed, !lanes.verify.changed)}>
                Verify · {lanes.verify.changed ? 'Δ ok' : 'no-Δ'}{lanes.verify.dhashBits !== undefined ? ` ${lanes.verify.dhashBits}b` : ''} {lanes.verify.totalStepMs}ms
              </span>
            )}
            {lanes.escalate && (
              <span style={badgeStyle(false, true)}>Escalate · deepseek-int</span>
            )}
          </div>

          {events.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                maxHeight: 118,
                overflowY: 'auto',
                fontFamily: 'var(--mono)',
                fontSize: 10,
                background: '#fff',
                border: '1px solid #d7e2db',
                borderRadius: 6,
                padding: '6px 8px',
              }}
            >
              {events.map((line, i) => (
                <div key={i} style={{ color: 'var(--ink)' }}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
