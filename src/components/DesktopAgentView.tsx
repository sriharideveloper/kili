import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoachGender } from '../data/coachProfiles';
import type { JarvisMood } from '../services/jarvis';
import { getSessionApiKey } from '../services/sarvam';
import {
  captureNativeDesktop,
  compileRunPlaybook,
  emergencyStop,
  executeApprovedActions,
  executeSkydiveStep,
  sendDesktopOverlay,
  type FocusBox,
  type HeatmapCell,
  type ModelSpeed,
  type MouseSpeed,
  type PendingApproval,
  type SkydiveCursor,
  type SkydiveMode,
  type SkydiveOverlayItem,
} from '../services/skydive';
import type { LanguageCode } from '../types';
import { ArrowRightIcon, CheckIcon, CloseIcon, SparkIcon } from './Icons';
import { JarvisAvatar } from './JarvisAvatar';
import { SkydivePilotBar } from './SkydivePilotBar';
import { SkydiveViewport, type FilmstripFrame } from './SkydiveViewport';

type SafetyPolicy = 'guide' | 'ask' | 'act';

interface StepLogItem {
  id: string;
  stepNum: number;
  thought: string;
  summary: string;
  latencyMs: number;
  model: string;
  screenType?: string;
  riskLevel?: string;
  previewUrl?: string;
}

interface DesktopAgentViewProps {
  name: string;
  gender: CoachGender;
  mood: JarvisMood;
  speaking: boolean;
  listening: boolean;
  hearing: boolean;
  thinking: boolean;
  micLevel: number;
  videoStream: MediaStream | null;
  lipSyncState: 'idle' | 'connecting' | 'live' | 'error';
  language: LanguageCode;
  desktopAvailable: boolean;
  onSpeak: (text: string) => void;
  onAwardXp: (amount: number) => void;
  onSavePlaybook: (pb: { title: string; description: string; goalTemplate: string; mode: SkydiveMode }) => void;
  pendingGoal?: string | null;
  onConsumePendingGoal?: () => void;
  onRunningChange?: (running: boolean) => void;
}

export function DesktopAgentView({
  name,
  gender,
  mood,
  speaking,
  listening,
  hearing,
  thinking,
  micLevel,
  videoStream,
  lipSyncState,
  language,
  desktopAvailable,
  onSpeak,
  onAwardXp,
  onSavePlaybook,
  pendingGoal,
  onConsumePendingGoal,
  onRunningChange,
}: DesktopAgentViewProps) {
  const [goal, setGoal] = useState('');
  const [policy, setPolicy] = useState<SafetyPolicy>('ask');
  const [modelSpeed, setModelSpeed] = useState<ModelSpeed>('fastest');
  const [mouseSpeed, setMouseSpeed] = useState<MouseSpeed>('normal');
  const [maxSteps, setMaxSteps] = useState(5);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);

  const [isRunning, setIsRunning] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Ready');
  const [modelLabel, setModelLabel] = useState('clef + 105b');
  const [lastLatency, setLastLatency] = useState<number | null>(null);
  const [screenType, setScreenType] = useState<string | undefined>(undefined);

  const [frameUrl, setFrameUrl] = useState('');
  const [usingDisplayMedia, setUsingDisplayMedia] = useState(false);
  const [overlays, setOverlays] = useState<SkydiveOverlayItem[]>([]);
  const [cursor, setCursor] = useState<SkydiveCursor | null>(null);
  const [cursorTrail, setCursorTrail] = useState<Array<{ x: number; y: number }>>([]);
  const [heatmap, setHeatmap] = useState<HeatmapCell[]>([]);
  const [focusBox, setFocusBox] = useState<FocusBox | null>(null);

  const [filmstrip, setFilmstrip] = useState<FilmstripFrame[]>([]);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);
  const [logs, setLogs] = useState<StepLogItem[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [compiling, setCompiling] = useState(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null);

  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  const stopAll = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (approvalResolverRef.current) {
      approvalResolverRef.current(false);
      approvalResolverRef.current = null;
    }
    setPendingApproval(null);
    setIsRunning(false);
    setStatusLabel('Stopped');
    await emergencyStop();
    await sendDesktopOverlay({ clear: true, active: false, statusText: 'Stopped' });
  }, []);

  // Global Esc emergency stop — exact Open Skydive safety guarantee
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (isRunning || pendingApproval)) {
        e.preventDefault();
        void stopAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRunning, pendingApproval, stopAll]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      abortRef.current?.abort();
    };
  }, []);

  const captureFromDisplayMedia = useCallback((): string | undefined => {
    const v = videoElRef.current;
    if (!v || !streamRef.current || v.readyState < 2 || !v.videoWidth) return undefined;
    const w = Math.min(1280, v.videoWidth);
    const h = Math.round((v.videoHeight / v.videoWidth) * w);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(v, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.78).split(',')[1] || undefined;
  }, []);

  const handleStartLiveScreen = useCallback(async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMsg('Screen share is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: 4 } },
        audio: false,
      });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      setUsingDisplayMedia(true);
      setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          void videoElRef.current.play().catch(() => {});
        }
      }, 60);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setUsingDisplayMedia(false);
        streamRef.current = null;
      });
      setStatusLabel('Window shared');
    } catch {
      setErrorMsg('Screen share cancelled.');
    }
  }, []);

  const handleStartNativeCapture = useCallback(async () => {
    setErrorMsg(null);
    if (!desktopAvailable) {
      await handleStartLiveScreen();
      return;
    }
    const cap = await captureNativeDesktop();
    if (!cap || !cap.ok) {
      setErrorMsg('Local desktop capture unavailable — switching to browser screen share.');
      await handleStartLiveScreen();
      return;
    }
    setUsingDisplayMedia(false);
    setFrameUrl(cap.dataUrl);
    setStatusLabel('Desktop connected');
  }, [desktopAvailable, handleStartLiveScreen]);

  const waitForUserApproval = useCallback((approval: PendingApproval): Promise<boolean> => {
    return new Promise((resolve) => {
      approvalResolverRef.current = resolve;
      setPendingApproval(approval);
      setStatusLabel('Awaiting approval');
    });
  }, []);

  const runMission = useCallback(
    async (rawGoal?: string) => {
      const activeGoal = (rawGoal ?? goal).trim();
      if (!activeGoal || isRunning) return;
      if (rawGoal) setGoal(rawGoal);

      setErrorMsg(null);
      setIsRunning(true);
      setLogs([]);
      setFilmstrip([]);
      setCursorTrail([]);
      setPendingApproval(null);
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      const skydiveMode: SkydiveMode = policy === 'guide' ? 'guide' : 'control';
      const safetyGate = policy === 'ask';
      const history: Array<{ thought: string; summary: string }> = [];
      let completedSigs: string[] = [];
      let currSpeed = modelSpeed;
      const trail: Array<{ x: number; y: number }> = [];

      try {
        for (let step = 0; step < maxSteps; step++) {
          if (ctrl.signal.aborted) break;
          setStatusLabel(`Step ${step + 1}/${maxSteps} · hybrid`);

          // Primary path: route desktop voice & Run → straight through kili · TANDEM SSE stream
          // (mission checklist, live cursor_plan ripple, click_text OCR, read_screen stitching, window_action, dHash verify, DeepSeek escalation!)
          if (desktopAvailable && !usingDisplayMedia) {
            try {
              const tHdrs: Record<string, string> = { 'Content-Type': 'application/json' };
              const userSk = getSessionApiKey();
              if (userSk) tHdrs['x-sarvam-key'] = userSk;
              const tRes = await fetch('/api/skydive/tandem', {
                method: 'POST',
                credentials: 'include',
                headers: tHdrs,
                signal: ctrl.signal,
                body: JSON.stringify({ goal: activeGoal, policy, maxSteps: Math.max(maxSteps, 12) }),
              });
              if (tRes.ok && tRes.body) {
                const reader = tRes.body.getReader();
                const dec = new TextDecoder();
                let buf = '';
                let spokeEyes = false;
                let lastEyes = '';
                let idx = 0;
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  buf += dec.decode(value, { stream: true });
                  let sp = buf.indexOf('\n\n');
                  while (sp !== -1) {
                    const frame = buf.slice(0, sp);
                    buf = buf.slice(sp + 2);
                    sp = buf.indexOf('\n\n');
                    let ev = 'message';
                    const dataLines: string[] = [];
                    for (const line of frame.split('\n')) {
                      if (line.startsWith(':')) continue;
                      if (line.startsWith('event:')) ev = line.slice(6).trim();
                      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
                    }
                    if (!dataLines.length) continue;
                    let p: Record<string, unknown> = {};
                    try { p = JSON.parse(dataLines.join('\n')) as Record<string, unknown>; } catch { continue; }
                    if (ev === 'eyes' && p.ok && p.text) {
                      lastEyes = String(p.text);
                      setStatusLabel(lastEyes);
                      if (!spokeEyes) { spokeEyes = true; onSpeak(lastEyes); }
                    } else if (ev === 'plan') {
                      setModelLabel(`tandem · ${String(p.model || 'gemma4')}`);
                      if (p.ms) setLastLatency(Number(p.ms));
                      if (p.thought) {
                        idx += 1;
                        setLogs((prev) => [...prev, { id: `td-${Date.now()}-${idx}`, stepNum: Number(p.step || idx), thought: String(p.thought), summary: 'planned', latencyMs: Number(p.ms || 0), model: String(p.model || 'tandem') }]);
                      }
                    } else if (ev === 'cursor_plan') {
                      const cx = Number(p.x), cy = Number(p.y);
                      const lbl = String(p.label || p.action || '');
                      const nxt = String(p.next || '');
                      if (Number.isFinite(cx) && Number.isFinite(cy)) {
                        setCursor({ x: cx, y: cy, label: lbl });
                        trail.push({ x: cx, y: cy });
                        setCursorTrail([...trail.slice(-10)]);
                      }
                      setStatusLabel(nxt ? `Going to: ${lbl} · Next: ${nxt}` : `Going to: ${lbl}`);
                    } else if (ev === 'answer' && p.text) {
                      const ansText = String(p.text);
                      setLogs((prev) => [...prev, { id: `ans-${Date.now()}`, stepNum: 1, thought: 'Answer', summary: ansText, latencyMs: 0, model: String(p.model || 'tandem') }]);
                      setStatusLabel(ansText.slice(0, 96));
                      onSpeak(ansText);
                    } else if (ev === 'exec') {
                      idx += 1;
                      setLogs((prev) => [...prev, { id: `ex-${Date.now()}-${idx}`, stepNum: Number(p.step || idx), thought: String(p.action || ''), summary: `${p.ok ? 'ok' : 'err'}${p.detail ? ` · ${String(p.detail)}` : ''}`, latencyMs: 0, model: 'tandem' }]);
                    } else if (ev === 'artifact') {
                      const url = p.url ? String(p.url) : undefined;
                      setLogs((prev) => [...prev, { id: `ar-${Date.now()}`, stepNum: idx + 1, thought: `Created ${String(p.kind || 'item')}`, summary: String(p.label || ''), latencyMs: 0, model: 'tandem', previewUrl: url }]);
                    } else if (ev === 'escalate') {
                      setStatusLabel(`Escalating → ${String(p.nextModel || 'deep')}`);
                    } else if (ev === 'done') {
                      const msg = String(p.message || 'Done');
                      const rsn = String(p.reason || 'completed');
                      setStatusLabel(msg.slice(0, 96));
                      if (rsn === 'completed' || rsn === 'answered') onAwardXp(30);
                      if (msg && msg !== lastEyes && rsn !== 'answered') onSpeak(msg);
                    }
                  }
                }
                break;
              }
            } catch (err) {
              if ((err as { name?: string })?.name === 'AbortError') break;
              // fall through cleanly only if SSE stream unavailable
            }
          }

          const browserImage = usingDisplayMedia ? captureFromDisplayMedia() : undefined;
          const res = await executeSkydiveStep({
            goal: activeGoal,
            imageBase64: browserImage,
            history,
            mode: skydiveMode,
            modelSpeed: currSpeed,
            mouseSpeed,
            showOverlay,
            safetyGate,
            autoEscalate: true,
            focusBox,
            completedSignatures: completedSigs,
            language,
            stepIndex: step,
            maxSteps,
            signal: ctrl.signal,
          });

          if (ctrl.signal.aborted) break;

          if (res.screenshot) {
            setFrameUrl(res.screenshot.startsWith('data:') ? res.screenshot : `data:image/jpeg;base64,${res.screenshot}`);
          }
          setOverlays(res.overlays || []);
          setCursor(res.cursor || null);
          if (res.cursor) {
            trail.push({ x: res.cursor.x, y: res.cursor.y });
            setCursorTrail([...trail.slice(-10)]);
          }
          setHeatmap(res.clef?.heatmap || []);
          setScreenType(res.clef?.screenType);
          setLastLatency(res.latencyMs);
          setModelLabel(res.model);

          if (res.newSignatures?.length) {
            completedSigs = [...completedSigs, ...res.newSignatures];
          }
          if (res.nextModelSpeed) currSpeed = res.nextModelSpeed;

          let stepSummary =
            res.executed?.map((ex) => ex.summary).filter(Boolean).join(' · ') ||
            (skydiveMode === 'guide' ? 'Highlighted target (read-only)' : 'Planned step');
          let firstPreview = res.executed?.find((ex) => ex.previewUrl)?.previewUrl;

          // Push frame into replay filmstrip
          const fId = `f-${Date.now()}-${step}`;
          if (res.screenshot) {
            setFilmstrip((prev) => [
              ...prev.slice(-7),
              {
                id: fId,
                thumbnail: res.screenshot.startsWith('data:') ? res.screenshot : `data:image/jpeg;base64,${res.screenshot}`,
                stepNum: step + 1,
                label: res.thought || stepSummary,
                confidence: res.clef?.bestCell?.score ?? res.clef?.screenConfidence,
                overlays: res.overlays || [],
                cursor: res.cursor || null,
                heatmap: res.clef?.heatmap,
              },
            ]);
            setActiveFrameId(fId);
          }

          if (res.spoken) onSpeak(res.spoken);

          // Human-in-the-loop safety approval gate (exact Open Skydive behavior!)
          if (res.status === 'approval_required' && res.pendingApproval) {
            const approved = await waitForUserApproval(res.pendingApproval);
            setPendingApproval(null);
            approvalResolverRef.current = null;
            if (ctrl.signal.aborted) break;

            if (approved) {
              setStatusLabel('Executing approved action');
              const exec = await executeApprovedActions({
                actions: res.pendingApproval.actions,
                mouseSpeed,
              });
              stepSummary = exec.executed?.map((e) => e.summary).join(' · ') || 'Approved action ran';
              firstPreview = exec.executed?.find((e) => e.previewUrl)?.previewUrl || firstPreview;
              if (exec.sawDone) {
                setLogs((prev) => [
                  ...prev,
                  {
                    id: fId,
                    stepNum: step + 1,
                    thought: res.thought,
                    summary: stepSummary,
                    latencyMs: res.latencyMs,
                    model: res.model,
                    screenType: res.clef?.screenType,
                    riskLevel: res.pendingApproval?.riskLevel,
                    previewUrl: firstPreview,
                  },
                ]);
                onAwardXp(30);
                setStatusLabel('Completed');
                break;
              }
            } else {
              stepSummary = 'Skipped by user';
            }
          }

          setLogs((prev) => [
            ...prev,
            {
              id: fId,
              stepNum: step + 1,
              thought: res.thought,
              summary: stepSummary,
              latencyMs: res.latencyMs,
              model: res.model,
              screenType: res.clef?.screenType,
              riskLevel: res.clef?.riskLevel,
              previewUrl: firstPreview,
            },
          ]);

          history.push({ thought: res.thought, summary: stepSummary });

          if (res.status === 'done' || res.status === 'guiding' || res.status === 'need_info') {
            onAwardXp(res.status === 'done' ? 30 : 15);
            setStatusLabel(res.status === 'done' ? 'Completed' : res.status === 'guiding' ? 'Guide ready' : 'Needs input');
            break;
          }
        }
      } catch (err) {
        if (!ctrl.signal.aborted) {
          const msg = err instanceof Error ? err.message : 'Skydive step failed';
          setErrorMsg(msg);
          setStatusLabel('Error');
        }
      } finally {
        setIsRunning(false);
        abortRef.current = null;
      }
    },
    [
      goal,
      isRunning,
      policy,
      modelSpeed,
      maxSteps,
      usingDisplayMedia,
      desktopAvailable,
      captureFromDisplayMedia,
      mouseSpeed,
      showOverlay,
      focusBox,
      language,
      onSpeak,
      waitForUserApproval,
      onAwardXp,
    ],
  );

  // Allow Workspace / Companion to jump straight into a Desktop run
  useEffect(() => {
    if (pendingGoal && pendingGoal.trim()) {
      const g = pendingGoal.trim();
      onConsumePendingGoal?.();
      setGoal(g);
      void runMission(g);
    }
  }, [pendingGoal, onConsumePendingGoal, runMission]);

  const handleCompilePlaybook = async () => {
    if (!logs.length || compiling) return;
    setCompiling(true);
    try {
      const pb = await compileRunPlaybook({
        goal,
        steps: logs.map((l) => ({ thought: l.thought, summary: l.summary })),
      });
      onSavePlaybook({
        title: pb.title,
        description: pb.description,
        goalTemplate: pb.goalTemplate,
        mode: pb.mode,
      });
      setStatusLabel(`Saved playbook: ${pb.title}`);
      onAwardXp(20);
    } catch {
      setErrorMsg('Could not compile playbook from this run.');
    } finally {
      setCompiling(false);
    }
  };

  const handleSelectFrame = (frame: FilmstripFrame) => {
    setActiveFrameId(frame.id);
    setFrameUrl(frame.thumbnail);
    setOverlays(frame.overlays);
    setCursor(frame.cursor);
    if (frame.heatmap) setHeatmap(frame.heatmap);
  };

  return (
    <div className="desktop-grid">
      {/* Main Annotated Desktop Stage (Valen-Team/open-skydive engine) */}
      <div className="desktop-viewport-col">
        <SkydiveViewport
          frameUrl={frameUrl}
          videoElRef={videoElRef}
          usingDisplayMedia={usingDisplayMedia}
          overlays={overlays}
          cursor={cursor}
          cursorTrail={cursorTrail}
          heatmap={heatmap}
          showHeatmap={showHeatmap}
          focusBox={focusBox}
          onFocusBoxChange={setFocusBox}
          filmstrip={filmstrip}
          activeFrameId={activeFrameId}
          onSelectFrame={handleSelectFrame}
          statusLabel={statusLabel}
          modelLabel={modelLabel}
          latencyMs={lastLatency}
          screenType={screenType}
          isActing={isRunning}
          overlayEnabled={showOverlay}
          onQuickPrompt={(p) => void runMission(p)}
          onStartLiveScreen={() => void handleStartLiveScreen()}
          onStartNativeCapture={() => void handleStartNativeCapture()}
          onToggleHeatmap={() => setShowHeatmap((v) => !v)}
        />
      </div>

      {/* Right Precision Inspector Rail */}
      <aside className="desktop-rail">
        {/* Mini Talking Simli Avatar stays visible & narrates every step */}
        <div className="rail-avatar-card">
          <JarvisAvatar
            name={name}
            gender={gender}
            mood={mood}
            speaking={speaking}
            listening={listening}
            hearing={hearing}
            thinking={thinking || isRunning}
            micLevel={micLevel}
            screenActive={Boolean(frameUrl || usingDisplayMedia)}
            videoStream={videoStream}
            lipSyncState={lipSyncState}
            compact
          />
        </div>

        {/* OpenAI Skydive v2 Hybrid Pilot (CDP + Win32 UIA + Batched Macros) */}
        <SkydivePilotBar policy={policy} onSpeak={onSpeak} />

        {/* Open-Skydive Control Mode & Settings */}
        <div className="rail-card">
          <div className="rail-card-head">
            <span className="section-label">SAFETY POLICY</span>
            <span className={`win-dot ${desktopAvailable ? 'is-on' : ''}`}>
              {desktopAvailable ? 'Win32 Ready' : 'Browser Share'}
            </span>
          </div>
          <div className="seg-group" role="group" aria-label="Execution safety mode">
            {([
              { id: 'guide', label: 'Guide', hint: 'Highlight only' },
              { id: 'ask', label: 'Ask', hint: 'Confirm clicks' },
              { id: 'act', label: 'Act', hint: 'Autonomous' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${policy === opt.id ? 'is-active' : ''}`}
                onClick={() => setPolicy(opt.id)}
                title={opt.hint}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="rail-toggles">
            <label className="mini-select">
              <span>Model</span>
              <select value={modelSpeed} onChange={(e) => setModelSpeed(e.target.value as ModelSpeed)}>
                <option value="fastest">Vision · Gemma 4</option>
                <option value="deep">Deep · GLM 5.3 Flash</option>
              </select>
            </label>
            <label className="mini-select">
              <span>Pointer</span>
              <select value={mouseSpeed} onChange={(e) => setMouseSpeed(e.target.value as MouseSpeed)}>
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
              </select>
            </label>
            <label className="mini-select">
              <span>Max Steps</span>
              <select value={maxSteps} onChange={(e) => setMaxSteps(Number(e.target.value))}>
                {[1, 3, 5, 8, 12].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`toggle-chip ${showOverlay ? 'is-on' : ''}`}
              onClick={() => setShowOverlay((v) => !v)}
            >
              Overlay
            </button>
          </div>
        </div>

        {/* Human-in-the-Loop Approval Gate */}
        {pendingApproval && (
          <div className="approval-card">
            <div className="approval-head">
              <span className="approval-badge">CONFIRM ACTION</span>
              <span className="approval-conf">
                Clef · {Math.round(pendingApproval.confidence * 100)}% risk check
              </span>
            </div>
            <p className="approval-summary">{pendingApproval.summary}</p>
            <div className="approval-actions">
              <button
                type="button"
                className="btn-approve"
                onClick={() => approvalResolverRef.current?.(true)}
              >
                <CheckIcon /> Approve &amp; Run
              </button>
              <button
                type="button"
                className="btn-skip"
                onClick={() => approvalResolverRef.current?.(false)}
              >
                <CloseIcon /> Skip
              </button>
            </div>
          </div>
        )}

        {/* Goal Composer */}
        <form
          className="rail-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void runMission();
          }}
        >
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Bring your target app (e.g. Paint, Excel) to front, then tell kili what to point at or do…"
            rows={2}
            className="rail-textarea"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void runMission();
              }
            }}
          />
          <div className="rail-composer-bar">
            <span className="esc-hint">Press Esc anytime to stop</span>
            {isRunning ? (
              <button type="button" className="btn-danger-sm" onClick={() => void stopAll()}>
                Stop (Esc)
              </button>
            ) : (
              <button type="submit" className="btn-primary-sm" disabled={!goal.trim()}>
                Run <ArrowRightIcon />
              </button>
            )}
          </div>
        </form>
        {errorMsg && <p className="micro-error">{errorMsg}</p>}
        {!desktopAvailable && (
          <div className="rail-card" style={{ gap: 6 }}>
            <span className="section-label">FULL WINDOWS CONTROL (NO .EXE FLAGGING)</span>
            <p className="trace-empty" style={{ margin: 0 }}>
              Browser Share works instantly here. For full Win32 pointer, shell &amp; MS Paint without Smart App Control warnings, run via signed Node.js:
            </p>
            <code className="shell-cmd" style={{ fontSize: 10 }}>
              git clone https://github.com/sriharideveloper/kili; cd kili; npm install; npm run build; npm start
            </code>
          </div>
        )}

        {/* Step Trace Timeline */}
        <div className="trace-card">
          <div className="rail-card-head">
            <span className="section-label">STEP TRACE ({logs.length})</span>
            {logs.length > 0 && (
              <button
                type="button"
                className="link-action"
                onClick={() => void handleCompilePlaybook()}
                disabled={compiling}
              >
                <SparkIcon /> {compiling ? 'Saving…' : 'Save Playbook'}
              </button>
            )}
          </div>
          {logs.length === 0 ? (
            <p className="trace-empty">
              Switch to <strong>Guide</strong> to highlight UI without clicking, or <strong>Ask</strong> to approve every step before execution.
            </p>
          ) : (
            <ul className="trace-list">
              {logs.map((l) => (
                <li key={l.id} className="trace-item">
                  <div className="trace-item-top">
                    <strong>#{l.stepNum}</strong>
                    <span className="trace-meta">{l.latencyMs}ms · {l.model}</span>
                  </div>
                  <p className="trace-thought">{l.thought || l.summary}</p>
                  <div className="trace-summary-row">
                    <span>{l.summary}</span>
                    {l.previewUrl && (
                      <a href={l.previewUrl} target="_blank" rel="noreferrer">
                        Open ↗
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
