import { useCallback, useEffect, useState } from 'react';
import { getSessionApiKey } from '../services/sarvam';

interface Telemetry {
  perceptionMs: number;
  cdpMs?: number;
  uiaMs?: number;
  planMs: number;
  execMs: number;
  totalMs: number;
  mode: string;
  model: string;
  batchSize: number;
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

/**
 * OpenAI Skydive v2 Hybrid Pilot Bar:
 * Connects Chrome CDP DOM (~20ms) + Win32 UI tree (~15ms) + WDA_EXCLUDEFROMCAPTURE invisible overlay
 * and executes batched 1-5 action macros in a single LLM call.
 */
export function SkydivePilotBar({ policy, onSpeak }: SkydivePilotBarProps) {
  const [cdpReady, setCdpReady] = useState(false);
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Hybrid ready');
  const [lastTel, setLastTel] = useState<Telemetry | null>(null);
  const [steps, setSteps] = useState<string[]>([]);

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

  useEffect(() => {
    void checkCdp();
  }, [checkCdp]);

  const launchChrome = async () => {
    setStatus('Launching Debug Chrome…');
    await fetch('/api/skydive/cdp/launch', {
      method: 'POST',
      credentials: 'include',
      headers: authHdrs(),
      body: JSON.stringify({ url: 'https://mail.google.com' }),
    });
    window.setTimeout(() => void checkCdp(), 1800);
    setStatus('Chrome ready on port 9222');
  };

  const runHybridLoop = async () => {
    if (!goal.trim() || running) return;
    setRunning(true);
    setSteps([]);
    const history: string[] = [];

    for (let i = 0; i < 6; i++) {
      setStatus(`Step ${i + 1}/6 · sensing…`);
      try {
        const res = await fetch('/api/skydive/hybrid-step', {
          method: 'POST',
          credentials: 'include',
          headers: authHdrs(),
          body: JSON.stringify({ goal: goal.trim(), policy, history }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          thought?: string;
          spoken?: string;
          done?: boolean;
          needsApproval?: boolean;
          telemetry?: Telemetry;
          execResults?: Array<{ action: string; ok: boolean; detail: string }>;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setStatus(data.error || 'Step failed');
          break;
        }
        if (data.telemetry) setLastTel(data.telemetry);
        const summary = `${data.thought || ''} ${(data.execResults || []).map((r) => `[${r.action}:${r.ok ? 'ok' : 'err'}]`).join(' ')}`.trim();
        history.push(summary);
        setSteps([...history]);
        if (data.spoken) onSpeak(data.spoken);

        if (data.needsApproval) {
          setStatus('Paused — risky action requires confirmation');
          break;
        }
        if (data.done || (data.execResults && data.execResults.length === 0)) {
          setStatus('Done');
          break;
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Network error');
        break;
      }
      await new Promise((r) => setTimeout(r, 180));
    }
    setRunning(false);
  };

  return (
    <div className="rail-card" style={{ borderColor: '#157a41', background: '#f4f7f5' }}>
      <div className="rail-card-head">
        <span className="section-label">SKYDIVE V2 · HYBRID PILOT</span>
        <span className={`win-dot ${cdpReady ? 'is-on' : ''}`}>
          {cdpReady ? 'CDP 9222 Live' : 'UIA + Vision'}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className="btn-ghost-xs" onClick={() => void launchChrome()}>
          {cdpReady ? 'Reconnect Chrome' : 'Launch Debug Chrome'}
        </button>
        <button type="button" className="btn-ghost-xs" onClick={() => void checkCdp()}>
          Refresh
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="field-input"
          style={{ flex: 1, fontSize: 12, padding: '6px 8px' }}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="e.g. Open Gmail & click Compose…"
          onKeyDown={(e) => { if (e.key === 'Enter') void runHybridLoop(); }}
        />
        <button type="button" className="btn-primary-sm" disabled={running || !goal.trim()} onClick={() => void runHybridLoop()}>
          {running ? '…' : 'Fly'}
        </button>
      </div>

      <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--i60)' }}>
        {status}
        {lastTel && (
          <> · {lastTel.mode} · {lastTel.batchSize}x batch · {lastTel.totalMs}ms (sense {lastTel.perceptionMs}ms / plan {lastTel.planMs}ms / exec {lastTel.execMs}ms)</>
        )}
      </div>

      {steps.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 90, overflowY: 'auto', fontSize: 11 }}>
          {steps.map((s, i) => (
            <div key={i} style={{ color: 'var(--ink)' }}><strong>{i + 1}.</strong> {s}</div>
          ))}
        </div>
      )}
    </div>
  );
}
