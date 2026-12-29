import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionApiKey } from '../services/sarvam';

interface LaneState {
  sense?: { ms: number; cdp: boolean; controls: number; elements: number; windowTitle: string };
  eyes?: { ms: number; text: string; ok: boolean };
  gate?: { ms: number; donePct: number; state: string; ok: boolean };
  plan?: { ms: number; model: string; ok: boolean; thought: string; fallback?: boolean };
  verify?: { execMs: number; totalStepMs: number; changed: boolean; dhashBits?: number };
  escalate?: { nextModel: string; reason: string };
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

/**
 * kili · TANDEM — Fool-Proof Speculative Parallel SSE Pilot Bar:
 * Sense (dHash BitBlt + Win32 UIA + CDP DOM) -> simultaneous Gemma4 Eyes + Clef Gate +
 * Qwen38/GLM5.3 Planner -> validated Exec -> perceptual Verify -> DeepSeek escalation.
 */
export function SkydivePilotBar({ policy, onSpeak }: SkydivePilotBarProps) {
  const [cdpReady, setCdpReady] = useState(false);
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Tandem ready · 5 models');
  const [stepLabel, setStepLabel] = useState('');
  const [lanes, setLanes] = useState<LaneState>({});
  const [events, setEvents] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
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

  useEffect(() => {
    void checkCdp();
    return () => {
      abortRef.current?.abort();
    };
  }, [checkCdp]);

  // Global Esc panic stop while Tandem is streaming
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
      setStatus(data.alreadyRunning ? 'Debug Chrome already connected' : 'Chrome launching on port 9222…');
      window.setTimeout(() => void checkCdp(), 1600);
    } catch {
      setStatus('Network error launching Chrome');
    }
  };

  const runTandem = async (overrideGoal?: string) => {
    const cleanGoal = (overrideGoal ?? goal).trim();
    if (!cleanGoal || running) return;
    if (overrideGoal) setGoal(overrideGoal);

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    spokeEyesRef.current = false;
    lastEyesTextRef.current = '';

    setRunning(true);
    setLanes({});
    setEvents([]);
    setStepLabel('S1');
    setStatus('Streaming parallel lanes… (Esc to stop)');

    const pushLog = (line: string) => {
      setEvents((prev) => [...prev.slice(-11), line]);
    };

    try {
      const res = await fetch('/api/skydive/tandem', {
        method: 'POST',
        credentials: 'include',
        headers: authHdrs(),
        signal: ctrl.signal,
        body: JSON.stringify({ goal: cleanGoal, policy, maxSteps: 5 }),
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
            if (line.startsWith(':')) continue; // SSE keepalive comment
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
            const m = Number(payload.maxSteps || 5);
            setStepLabel(`S${s}/${m}`);
            setStatus(`Step ${s}/${m} · firing parallel lanes…`);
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
            pushLog(`verify ${changed ? 'Δ changed' : 'no-Δ'}${dhashBits !== undefined ? ` (${dhashBits}b)` : ''} · exec ${execMs}ms · step ${totalStepMs}ms`);
          } else if (evName === 'escalate') {
            const nextModel = String(payload.nextModel || 'deepseekv4.1-flash-1017-interactive');
            const reason = String(payload.reason || 'retry');
            setLanes((prev) => ({ ...prev, escalate: { nextModel, reason } }));
            setStatus(`Escalating → ${shortModelName(nextModel)} (${reason})`);
            pushLog(`escalate → ${shortModelName(nextModel)} (${reason})`);
          } else if (evName === 'done') {
            sawDone = true;
            const msg = String(payload.message || 'Done.');
            const reason = String(payload.reason || 'completed');
            setStatus(`${reason}: ${msg}`);
            pushLog(`done (${reason}) · ${msg}`);
            if (msg && msg !== lastEyesTextRef.current) onSpeak(msg);
          }
        }
      }

      if (!sawDone && !ctrl.signal.aborted) {
        setStatus('Stream ended unexpectedly — retry or check server log.');
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setStatus(err instanceof Error ? err.message : 'Stream error');
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setRunning(false);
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
    <div className="rail-card" style={{ borderColor: '#157a41', background: '#f4f7f5' }}>
      <div className="rail-card-head">
        <span className="section-label">KILI · TANDEM ({policy.toUpperCase()})</span>
        <span className={`win-dot ${cdpReady ? 'is-on' : ''}`}>
          {cdpReady ? 'CDP 9222 Live' : running ? stepLabel : 'UIA + Vision'}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="btn-ghost-xs" onClick={() => void launchChrome()}>
          {cdpReady ? 'Chrome Live' : 'Launch Debug Chrome'}
        </button>
        <button type="button" className="btn-ghost-xs" onClick={() => void checkCdp()}>
          Refresh
        </button>
        <button
          type="button"
          className="btn-ghost-xs"
          disabled={running}
          onClick={() => void runTandem('Describe what is open on screen and do not click anything.')}
        >
          Safe Test
        </button>
        {lanes.sense && (
          <span style={badgeStyle(true)}>Sense {lanes.sense.ms}ms</span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="field-input"
          style={{ flex: 1, fontSize: 12, padding: '6px 8px' }}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="e.g. Open Gmail & click Compose…"
          onKeyDown={(e) => { if (e.key === 'Enter') void runTandem(); }}
        />
        {running ? (
          <button
            type="button"
            className="btn-primary-sm"
            style={{ background: '#b42318', borderColor: '#b42318' }}
            onClick={stopTandem}
          >
            Stop
          </button>
        ) : (
          <button type="button" className="btn-primary-sm" disabled={!goal.trim()} onClick={() => void runTandem()}>
            Stream
          </button>
        )}
      </div>

      {/* Live Parallel Model Lane Badges */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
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
          <span style={badgeStyle(false, true)}>
            Escalate · deepseek-int
          </span>
        )}
      </div>

      <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--i60)' }}>
        {status}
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
  );
}
