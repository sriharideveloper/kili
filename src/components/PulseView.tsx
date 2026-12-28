import { useMemo, useRef, useState } from 'react';
import type { AvatarVisualMode, CoachGender } from '../data/coachProfiles';
import {
  buildGmailDraftUrl,
  buildWhatsAppUrl,
  readImageAsCompactJpeg,
  type BusinessProfile,
} from '../services/business';
import type { JarvisMood } from '../services/jarvis';
import {
  formatInrShort,
  parseCsvToRecords,
  PULSE_PRESETS,
  scanPulse,
  type PulseRecord,
  type PulseScanResult,
} from '../services/pulse';
import { unlockVoiceAudio } from '../services/sarvam';
import type { LanguageCode } from '../types';
import {
  ArrowRightIcon,
  CloseIcon,
  EyeIcon,
  MicIcon,
  PopOutIcon,
  SparkIcon,
  VolumeOnIcon,
} from './Icons';
import { JarvisAvatar } from './JarvisAvatar';
import { RichAnswer } from './RichAnswer';

interface PulseViewProps {
  profile: BusinessProfile;
  onUpdateProfile: (next: BusinessProfile) => void;
  language: LanguageCode;
  coachName: string;
  coachGender: CoachGender;
  visualMode: AvatarVisualMode;
  mood: JarvisMood;
  speaking: boolean;
  listening: boolean;
  hearing: boolean;
  micLevel: number;
  screenActive: boolean;
  videoStream: MediaStream | null;
  lipSyncState: 'idle' | 'connecting' | 'live' | 'error';
  simliIsLive: boolean;
  simliStatus: 'idle' | 'connecting' | 'live' | 'error';
  simliError: string | null;
  liveMicEnabled: boolean;
  pipOpen: boolean;
  caption: string;
  camEnabled: boolean;
  camPresence: string;
  camVideoRef: React.RefObject<HTMLVideoElement | null>;
  camError: string | null;
  onToggleCam: () => void;
  onCaptureCamSnapshot: () => string | null;
  onSpeak: (text: string) => void;
  onToggleLipSync: () => void;
  onTogglePopOut: () => void;
  onToggleMic: () => void;
  onSwapGender: () => void;
  onToggleVisualMode: () => void;
  onAwardXp: (xp: number) => void;
  onOpenBusinessDesk: () => void;
}

const CAM_STATE_LABELS: Record<string, string> = {
  peak_busy: 'Peak · Busy Floor',
  steady_normal: 'Steady · Clean Ops',
  empty_slow: 'Slow / Unstaffed',
  issue_detected: 'Issue Detected',
};

const FOCUS_LABELS: Record<string, string> = {
  cashflow: 'Cashflow & Overdue',
  margin: 'Margin & Waste',
  camera_ops: 'Shop Floor / CCTV',
  scope_creep: 'Scope Creep',
  growth: 'Growth Ready',
};

export function PulseView({
  profile,
  onUpdateProfile,
  language,
  coachName,
  coachGender,
  visualMode,
  mood,
  speaking,
  listening,
  hearing,
  micLevel,
  screenActive,
  videoStream,
  lipSyncState,
  simliIsLive,
  simliStatus,
  simliError,
  liveMicEnabled,
  pipOpen,
  caption,
  camEnabled,
  camPresence,
  camVideoRef,
  camError,
  onToggleCam,
  onCaptureCamSnapshot,
  onSpeak,
  onToggleLipSync,
  onTogglePopOut,
  onToggleMic,
  onSwapGender,
  onToggleVisualMode,
  onAwardXp,
  onOpenBusinessDesk,
}: PulseViewProps) {
  const [presetId, setPresetId] = useState<string>(PULSE_PRESETS[0].id);
  const [customRecords, setCustomRecords] = useState<PulseRecord[] | null>(null);
  const [customName, setCustomName] = useState<string>('');
  const [uploadedFrame, setUploadedFrame] = useState<string | null>(null);
  const [uploadedFrameName, setUploadedFrameName] = useState<string>('');
  const [question, setQuestion] = useState<string>('');
  const [deep, setDeep] = useState<boolean>(false);
  const [scanning, setScanning] = useState<boolean>(false);
  const [result, setResult] = useState<PulseScanResult | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [streamErr, setStreamErr] = useState<string | null>(null);

  const csvRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);

  const activePreset = useMemo(
    () => PULSE_PRESETS.find((p) => p.id === presetId) || PULSE_PRESETS[0],
    [presetId],
  );
  const activeRecords = customRecords || activePreset.records;
  const activeLabel = customRecords ? customName || 'Custom CSV' : activePreset.label;

  // Instant client-side preview stats before even hitting the LLM
  const liveStats = useMemo(() => {
    let rev = 0;
    let overdue = 0;
    let overdueCount = 0;
    for (const r of activeRecords) {
      const amt = Number(r.amount || r.revenue || r.total || r.value || 0);
      if (Number.isFinite(amt) && amt > 0) rev += amt;
      const st = String(r.status || '').toLowerCase();
      const dd = Number(r.days_due || r.overdue || 0);
      if (/overdue|unpaid|pending|late/.test(st) || dd >= 15) {
        if (amt > 0) {
          overdue += amt;
          overdueCount += 1;
        }
      }
    }
    return { rev, overdue, overdueCount, rows: activeRecords.length };
  }, [activeRecords]);

  const switchPreset = (id: string) => {
    const next = PULSE_PRESETS.find((p) => p.id === id);
    if (!next) return;
    setPresetId(id);
    setCustomRecords(null);
    setCustomName('');
    setResult(null);
    onUpdateProfile({
      ...profile,
      name: next.businessName,
      industry: next.industry,
      policy: next.policy,
    });
  };

  const handleCsvUpload = async (file?: File | null) => {
    if (!file) return;
    setStreamErr(null);
    try {
      const text = await file.text();
      const rows = parseCsvToRecords(text);
      if (rows.length === 0) {
        setStreamErr('CSV needs a header row and at least 1 data row.');
        return;
      }
      setCustomRecords(rows);
      setCustomName(file.name);
      setResult(null);
    } catch {
      setStreamErr('Could not read CSV file.');
    }
  };

  const handleFrameUpload = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStreamErr('Attach a PNG, JPG, or WEBP camera/CCTV photo.');
      return;
    }
    setStreamErr(null);
    try {
      const jpeg = await readImageAsCompactJpeg(file);
      setUploadedFrame(jpeg);
      setUploadedFrameName(file.name);
    } catch {
      setStreamErr('Could not read image.');
    }
  };

  const runScan = async (overrideQ?: string) => {
    if (scanning) return;
    unlockVoiceAudio();
    const q = (overrideQ ?? question).trim() || activePreset.quickPrompts[0];
    if (overrideQ) setQuestion(overrideQ);
    setScanning(true);
    setStreamErr(null);

    // Priority: uploaded CCTV photo -> live webcam frame -> none
    let frame: string | null = uploadedFrame;
    if (!frame && camEnabled) {
      const snap = onCaptureCamSnapshot();
      if (snap) frame = snap;
    }

    const res = await scanPulse({
      question: q,
      records: activeRecords,
      presetName: activeLabel,
      imageBase64: frame,
      language,
      deep,
      businessProfile: { ...profile, assistantName: coachName },
    });

    setScanning(false);
    setResult(res);
    if (res.ok) {
      onAwardXp(frame ? 22 : 15);
      onSpeak(res.spokenBrief || res.pulseHeadline);
    } else {
      onSpeak(res.error || 'Pulse scan failed.');
    }
  };

  const copyWa = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // ignore
    }
  };

  const toneClass = (pct: number, invert = false) => {
    const val = invert ? 100 - pct : pct;
    return val >= 70 ? 'is-high' : val >= 40 ? 'is-mid' : 'is-low';
  };

  return (
    <div className="pulse-grid">
      {/* Left — Ultra-Simple 3-Stream Operations Brain */}
      <section className="pulse-main">
        {/* Hero Simplicity Header */}
        <div className="pulse-hero">
          <div>
            <span className="section-label">LIVE OPERATIONS BRAIN · 3 STREAMS FUSED</span>
            <h1 className="pulse-title">Just ask how your business is doing.</h1>
          </div>
          <div className="pulse-hero-right">
            <button
              type="button"
              className={`brain-opt biz-deep-btn ${deep ? 'is-active' : ''}`}
              onClick={() => setDeep((d) => !d)}
            >
              {deep ? 'Deep · On' : 'Fast · GLM'}
            </button>
            <button type="button" className="btn-ghost-xs" onClick={onOpenBusinessDesk}>
              Quotes &amp; Invoices →
            </button>
          </div>
        </div>

        {/* 3 Live Stream Connectors (Dead Simple) */}
        <div className="pulse-streams">
          {/* Stream 1: Company Brain / Records */}
          <div className="pulse-stream-card is-on">
            <div className="pulse-stream-head">
              <span className="pulse-stream-dot is-on" />
              <span className="section-label">1 · COMPANY RECORDS</span>
              <span className="pulse-mini-badge">{liveStats.rows} rows</span>
            </div>
            <strong className="pulse-stream-title">{activeLabel}</strong>
            <div className="pulse-stream-stat">
              <span>{formatInrShort(liveStats.rev)} billed</span>
              {liveStats.overdue > 0 && (
                <em className="is-risk">{formatInrShort(liveStats.overdue)} overdue</em>
              )}
            </div>
            <div className="pulse-stream-btns">
              {PULSE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`pulse-pill-btn ${!customRecords && presetId === p.id ? 'is-active' : ''}`}
                  onClick={() => switchPreset(p.id)}
                >
                  {p.id === 'roastery-shop' ? 'Shop' : 'Freelance'}
                </button>
              ))}
              <input
                ref={csvRef}
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={(e) => {
                  void handleCsvUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button type="button" className="pulse-pill-btn" onClick={() => csvRef.current?.click()}>
                + CSV
              </button>
            </div>
          </div>

          {/* Stream 2: Live Shop Cam / CCTV */}
          <div className={`pulse-stream-card ${camEnabled || uploadedFrame ? 'is-on' : ''}`}>
            <div className="pulse-stream-head">
              <span className={`pulse-stream-dot ${camEnabled || uploadedFrame ? 'is-on' : ''}`} />
              <span className="section-label">2 · SHOP CAM / CCTV</span>
              <span className="pulse-mini-badge">
                {uploadedFrame ? 'Frame' : camEnabled ? (camPresence === 'away' ? 'Away' : 'Live') : 'Optional'}
              </span>
            </div>
            <div className="pulse-cam-body">
              {uploadedFrame ? (
                <div className="pulse-cam-thumb-row">
                  <img src={uploadedFrame} alt="Uploaded CCTV frame" className="pulse-cam-thumb" />
                  <div className="pulse-cam-meta">
                    <strong>{uploadedFrameName || 'CCTV Frame'}</strong>
                    <span>Clef 27B + gemma4 ready</span>
                  </div>
                  <button
                    type="button"
                    className="icon-tiny"
                    onClick={() => {
                      setUploadedFrame(null);
                      setUploadedFrameName('');
                    }}
                    aria-label="Remove frame"
                  >
                    <CloseIcon />
                  </button>
                </div>
              ) : camEnabled ? (
                <video
                  ref={camVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="pulse-cam-live"
                  aria-label="Live shop camera preview"
                />
              ) : (
                <p className="pulse-cam-empty">
                  Spot queues, clutter, empty shelves, or unstaffed counters via live webcam or any CCTV snapshot.
                </p>
              )}
            </div>
            <div className="pulse-stream-btns">
              <button
                type="button"
                className={`pulse-pill-btn ${camEnabled ? 'is-active' : ''}`}
                onClick={onToggleCam}
              >
                <EyeIcon /> {camEnabled ? 'Stop Cam' : 'Live Cam'}
              </button>
              <input
                ref={imgRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void handleFrameUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button type="button" className="pulse-pill-btn" onClick={() => imgRef.current?.click()}>
                + Photo
              </button>
            </div>
          </div>

          {/* Stream 3: Owner Pulse Status */}
          <div className={`pulse-stream-card ${result?.ok ? 'is-on' : ''}`}>
            <div className="pulse-stream-head">
              <span className={`pulse-stream-dot ${result?.ok ? 'is-on' : ''}`} />
              <span className="section-label">3 · AI OPS BRAIN</span>
              <span className="pulse-mini-badge">5 models</span>
            </div>
            <strong className="pulse-stream-title">
              {result?.ok ? result.shopStatus : 'Ready to Scan'}
            </strong>
            <p className="pulse-cam-empty">
              {result?.prism
                ? `Focus: ${FOCUS_LABELS[result.prism.topFocus] || result.prism.topFocus} (${result.prism.focusConfidence}%)`
                : 'Prism + Clef 27B + gemma4 + GLM 5.3 + Bulbul v3.'}
            </p>
            <div className="pulse-stream-btns">
              <button
                type="button"
                className={`pulse-pill-btn ${liveMicEnabled ? 'is-active' : ''}`}
                onClick={onToggleMic}
              >
                <MicIcon /> {liveMicEnabled ? 'Mic Live' : 'Voice Ask'}
              </button>
              <button
                type="button"
                className="pulse-pill-btn is-active"
                disabled={scanning}
                onClick={() => void runScan()}
              >
                {scanning ? 'Scanning…' : 'Run Full Scan'}
              </button>
            </div>
          </div>
        </div>

        {(streamErr || camError) && <p className="micro-error">{streamErr || camError}</p>}

        {/* ONE Giant Simple Ask Bar */}
        <form
          className="pulse-ask-bar"
          onSubmit={(e) => {
            e.preventDefault();
            void runScan();
          }}
        >
          <input
            className="pulse-ask-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Talk to ${coachName}: "How's my shop today? What's bleeding money?"`}
          />
          <button
            type="button"
            className={`pulse-mic-btn ${liveMicEnabled ? 'is-live' : ''}`}
            onClick={onToggleMic}
            title="Hands-free voice ask"
            aria-label="Toggle voice mic"
          >
            <MicIcon />
          </button>
          <button type="submit" className="pulse-scan-btn" disabled={scanning}>
            <span>{scanning ? 'Scanning…' : 'Scan Pulse'}</span>
            <ArrowRightIcon />
          </button>
        </form>

        <div className="pulse-quick-row">
          {activePreset.quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              className="quick-chip"
              disabled={scanning}
              onClick={() => void runScan(qp)}
            >
              {qp}
            </button>
          ))}
        </div>

        {/* Scanning Loader */}
        {scanning && (
          <div className="biz-loading">
            <span className="zbar-dot is-live" />
            <span>
              Fusing <strong>{activeLabel}</strong> ({liveStats.rows} rows)
              {uploadedFrame || camEnabled ? ' + live camera via Clef 27B & gemma4' : ''} +{' '}
              <strong>Sarvam Prism</strong> flaw radar…
            </span>
          </div>
        )}

        {/* Live Pulse Result */}
        {result && !scanning && (
          <div className="pulse-result">
            {/* Calibrated Strip */}
            <div className="biz-triage-strip">
              <div className={`biz-kpi ${result.shopStatus === 'HEALTHY' ? 'is-low' : result.shopStatus === 'ALERT' ? 'is-high' : 'is-mid'}`}>
                <span className="biz-kpi-label">SHOP STATUS</span>
                <strong className="biz-kpi-val">{result.shopStatus}</strong>
                <small>{result.rowCount} rows{result.hasCamera ? ' + CCTV' : ''}</small>
              </div>
              {result.prism && (
                <>
                  <div className={`biz-kpi ${toneClass(result.prism.healthPct, true)}`}>
                    <span className="biz-kpi-label">HEALTH SCORE</span>
                    <strong className="biz-kpi-val">{result.prism.healthPct}%</strong>
                    <div className="biz-bar"><i style={{ width: `${result.prism.healthPct}%` }} /></div>
                  </div>
                  <div className={`biz-kpi ${toneClass(result.prism.bleedRiskPct)}`}>
                    <span className="biz-kpi-label">MONEY BLEED RISK</span>
                    <strong className="biz-kpi-val">{result.prism.bleedRiskPct}%</strong>
                    <div className="biz-bar"><i style={{ width: `${result.prism.bleedRiskPct}%` }} /></div>
                  </div>
                  <div className={`biz-kpi ${toneClass(result.prism.urgencyPct)}`}>
                    <span className="biz-kpi-label">URGENCY</span>
                    <strong className="biz-kpi-val">{result.prism.urgencyPct}%</strong>
                    <div className="biz-bar"><i style={{ width: `${result.prism.urgencyPct}%` }} /></div>
                  </div>
                </>
              )}
              {result.camClef && (
                <div className={`biz-kpi ${result.camClef.state === 'issue_detected' ? 'is-high' : result.camClef.state === 'empty_slow' ? 'is-mid' : 'is-low'}`}>
                  <span className="biz-kpi-label">CCTV · CLEF 27B</span>
                  <strong className="biz-kpi-val">{CAM_STATE_LABELS[result.camClef.state] || result.camClef.state}</strong>
                  <small>{result.camClef.confidence}% conf · {result.camClef.needsAttentionPct}% alert</small>
                </div>
              )}
            </div>

            <div className="pulse-res-head">
              <div className="biz-res-meta">
                {result.model && <em className="meta-pill is-model">{result.model}</em>}
                {typeof result.latencyMs === 'number' && (
                  <em className="meta-pill is-dim">{(result.latencyMs / 1000).toFixed(1)}s</em>
                )}
              </div>
              <h2 className="biz-res-title">{result.pulseHeadline}</h2>
              {result.nextMove && (
                <div className="pulse-next-move">
                  <span>DO NEXT (10 MIN)</span>
                  <strong>{result.nextMove}</strong>
                </div>
              )}
            </div>

            {result.camObservation && (
              <div className="pulse-cam-read">
                <span className="biz-tag">LIVE CAMERA · GEMMA4</span>
                <p>{result.camObservation}</p>
              </div>
            )}

            {result.directAnswer && (
              <div className="biz-summary-box">
                <RichAnswer text={result.directAnswer} />
              </div>
            )}

            {/* Ranked Flaws Radar */}
            {result.flaws.length > 0 && (
              <div className="pulse-flaws-wrap">
                <div className="rail-card-head">
                  <span className="section-label">FLAWS CAUGHT ({result.flaws.length}) · RANKED BY ₹ IMPACT</span>
                  <button type="button" className="btn-ghost-xs" onClick={() => onSpeak(result.spokenBrief)}>
                    <VolumeOnIcon /> Replay Brief
                  </button>
                </div>
                <div className="pulse-flaws-list">
                  {result.flaws.map((flaw, i) => (
                    <article key={i} className={`pulse-flaw-card is-${flaw.severity.toLowerCase()}`}>
                      <div className="pulse-flaw-top">
                        <div className="pulse-flaw-badges">
                          <span className="biz-tag">{flaw.stream}</span>
                          <span className={`pulse-sev is-${flaw.severity.toLowerCase()}`}>{flaw.severity}</span>
                        </div>
                        {flaw.rupeeImpact && <strong className="pulse-rupee">{flaw.rupeeImpact}</strong>}
                      </div>
                      <h3>{flaw.title}</h3>
                      <p className="pulse-evidence">{flaw.evidence}</p>
                      <div className="pulse-fix-row">
                        <span><strong>Fix:</strong> {flaw.fixAction}</span>
                        <div className="biz-action-btns">
                          {flaw.whatsappDraft && (
                            <>
                              <button
                                type="button"
                                className="btn-ghost-xs"
                                onClick={() => void copyWa(i, flaw.whatsappDraft!)}
                              >
                                {copiedIdx === i ? 'Copied!' : 'Copy WA'}
                              </button>
                              <a
                                className="btn-emerald-sm"
                                href={buildWhatsAppUrl(flaw.whatsappDraft)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                WhatsApp ↗
                              </a>
                            </>
                          )}
                          {(flaw.emailSubject || flaw.emailBody) && (
                            <a
                              className="btn-primary-sm"
                              href={buildGmailDraftUrl({
                                to: '',
                                subject: flaw.emailSubject || flaw.title,
                                body: flaw.emailBody || flaw.fixAction,
                              })}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Gmail Draft ↗
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!result && !scanning && (
          <div className="biz-empty">
            <span className="section-label">ONE BRAIN · ZERO DASHBOARD LEARNING CURVE</span>
            <h3>Hit &ldquo;Scan Pulse&rdquo; — {coachName} reads your records + shop camera and calls out every leak.</h3>
            <p>
              Pre-loaded with realistic <strong>Retail / Cafe Shop</strong> and <strong>Freelance / Agency</strong> ledgers.
              Upload your own <code>.csv</code> from Tally/Excel or switch on your webcam/CCTV photo to catch floor issues
              in real time via <strong>Clef 27B</strong>.
            </p>
          </div>
        )}
      </section>

      {/* Right — Talking Round Avatar Orb / Simli WebRTC Ops Manager */}
      <aside className="biz-side">
        <JarvisAvatar
          name={coachName}
          gender={coachGender}
          visualMode={visualMode}
          mood={mood}
          speaking={speaking}
          listening={listening}
          hearing={hearing}
          thinking={scanning}
          micLevel={micLevel}
          screenActive={screenActive}
          videoStream={videoStream}
          lipSyncState={lipSyncState}
          onQuickSwapGender={onSwapGender}
          onToggleVisualMode={onToggleVisualMode}
        />

        <div className="caption-bar">
          <p>{result?.spokenBrief || caption}</p>
        </div>

        <button
          type="button"
          className={`btn-lipsync-sleek ${simliIsLive ? 'is-live' : ''}`}
          onClick={onToggleLipSync}
        >
          <SparkIcon />
          <span>
            {simliIsLive
              ? 'Live Lip-Sync Active · Stop'
              : simliStatus === 'connecting'
                ? 'Connecting Simli WebRTC…'
                : 'Start Hyperreal Lip-Sync (Simli)'}
          </span>
        </button>

        <div className="avatar-actions-pair">
          <button type="button" className="btn-secondary" onClick={onTogglePopOut}>
            <PopOutIcon />
            <span>{pipOpen ? 'Close Capsule' : 'Pop Out'}</span>
          </button>
          <button
            type="button"
            className={`btn-secondary ${liveMicEnabled ? 'is-live' : ''}`}
            onClick={onToggleMic}
          >
            <MicIcon />
            <span>{liveMicEnabled ? 'Mic Live' : 'Talk Live'}</span>
          </button>
        </div>

        {simliError && <p className="micro-error">{simliError}</p>}
      </aside>
    </div>
  );
}
