import { useRef, useState } from 'react';
import type { AvatarVisualMode, CoachGender } from '../data/coachProfiles';
import {
  analyzeBusinessTask,
  buildGmailDraftUrl,
  buildWhatsAppUrl,
  BUSINESS_SAMPLES,
  downloadDeliverable,
  previewDeliverable,
  readImageAsCompactJpeg,
  type BusinessAnalysisResult,
  type BusinessProfile,
} from '../services/business';
import type { JarvisMood } from '../services/jarvis';
import { unlockVoiceAudio } from '../services/sarvam';
import type { LanguageCode } from '../types';
import {
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  MicIcon,
  PopOutIcon,
  SparkIcon,
  VolumeOnIcon,
} from './Icons';
import { JarvisAvatar } from './JarvisAvatar';
import { RichAnswer } from './RichAnswer';

interface BusinessDeskViewProps {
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
  onSpeak: (text: string) => void;
  onToggleLipSync: () => void;
  onTogglePopOut: () => void;
  onToggleMic: () => void;
  onSwapGender: () => void;
  onToggleVisualMode: () => void;
  onAwardXp: (xp: number) => void;
  onOpenFollowUp: (prompt: string) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  collections: 'Collections / AR',
  customer_issue: 'Customer Issue',
  vendor_quote: 'Vendor Quote',
  sales_lead: 'Sales Lead',
  operations: 'Operations',
};

const CLEF_FLAG_LABELS: Record<string, string> = {
  clean: 'Terms look clean',
  hidden_cost: 'Hidden cost / tax risk',
  escalation: 'Escalation / dispute',
  missing_info: 'Missing GST / terms',
};

export function BusinessDeskView({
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
  onSpeak,
  onToggleLipSync,
  onTogglePopOut,
  onToggleMic,
  onSwapGender,
  onToggleVisualMode,
  onAwardXp,
  onOpenFollowUp,
}: BusinessDeskViewProps) {
  const [taskInput, setTaskInput] = useState('');
  const [deepMode, setDeepMode] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftProfile, setDraftProfile] = useState<BusinessProfile>(profile);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BusinessAnalysisResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<'wa' | 'email' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const runAnalysis = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? taskInput).trim();
    if ((!prompt && !imageDataUrl) || running) return;
    unlockVoiceAudio();
    if (promptOverride) setTaskInput(promptOverride);
    setRunning(true);
    setUploadError(null);
    setResult(null);

    const res = await analyzeBusinessTask({
      input: prompt,
      imageBase64: imageDataUrl,
      language,
      deep: deepMode,
      businessProfile: { ...profile, assistantName: coachName },
    });

    setRunning(false);
    setResult(res);
    if (res.ok) {
      onAwardXp(res.deliverable ? 20 : 12);
      onSpeak(res.spokenBrief || res.headline);
    } else {
      onSpeak(res.error || 'Could not complete analysis.');
    }
  };

  const handleFilePick = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Please upload a PNG, JPG, or WEBP screenshot/bill photo.');
      return;
    }
    setUploadError(null);
    try {
      const compact = await readImageAsCompactJpeg(file);
      setImageDataUrl(compact);
      setImageName(file.name);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process image');
    }
  };

  const copyText = async (key: 'wa' | 'email', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const triageTone = (pct: number) => (pct >= 70 ? 'is-high' : pct >= 40 ? 'is-mid' : 'is-low');

  return (
    <div className="biz-grid">
      {/* Left Main Workbench — zero.university crisp architectural desk */}
      <section className="biz-main">
        {/* Editable Business Profile Strip */}
        <div className="biz-profile-strip">
          <div className="biz-profile-info">
            <span className="section-label">BUSINESS DESK · AI CHIEF OF STAFF</span>
            <div className="biz-profile-line">
              <strong>{profile.name}</strong>
              <span className="biz-sep">·</span>
              <span>{profile.industry}</span>
              <span className="biz-sep">·</span>
              <span className="biz-tone">{profile.tone}</span>
            </div>
            <p className="biz-policy-line">{profile.policy}</p>
          </div>
          <div className="biz-profile-actions">
            <button
              type="button"
              className={`brain-opt biz-deep-btn ${deepMode ? 'is-active' : ''}`}
              onClick={() => setDeepMode((d) => !d)}
              title="Use DeepSeek v4.1 Flash for deeper margin/negotiation reasoning"
            >
              {deepMode ? 'Deep · On' : 'Fast · GLM'}
            </button>
            <button
              type="button"
              className="btn-ghost-xs"
              onClick={() => {
                setDraftProfile(profile);
                setEditingProfile((v) => !v);
              }}
            >
              {editingProfile ? 'Cancel' : 'Edit Profile'}
            </button>
          </div>
        </div>

        {editingProfile && (
          <form
            className="biz-profile-editor"
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateProfile(draftProfile);
              setEditingProfile(false);
            }}
          >
            <label className="field-stack">
              <span>Business Name</span>
              <input
                className="field-input"
                value={draftProfile.name}
                onChange={(e) => setDraftProfile((p) => ({ ...p, name: e.target.value }))}
              />
            </label>
            <label className="field-stack">
              <span>Industry</span>
              <input
                className="field-input"
                value={draftProfile.industry}
                onChange={(e) => setDraftProfile((p) => ({ ...p, industry: e.target.value }))}
              />
            </label>
            <label className="field-stack">
              <span>Reply Tone</span>
              <input
                className="field-input"
                value={draftProfile.tone}
                onChange={(e) => setDraftProfile((p) => ({ ...p, tone: e.target.value }))}
                placeholder="firm yet polite"
              />
            </label>
            <label className="field-stack biz-span-full">
              <span>GST / Payment / Refund Policy</span>
              <input
                className="field-input"
                value={draftProfile.policy}
                onChange={(e) => setDraftProfile((p) => ({ ...p, policy: e.target.value }))}
              />
            </label>
            <div className="biz-editor-foot biz-span-full">
              <button type="submit" className="btn-primary-sm">
                <CheckIcon /> Save Business Context
              </button>
            </div>
          </form>
        )}

        {/* 1-Click Indian SMB Sample Cases */}
        <div className="biz-samples-grid">
          {BUSINESS_SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="biz-sample-card"
              disabled={running}
              onClick={() => void runAnalysis(s.prompt)}
            >
              <div className="biz-sample-top">
                <span className="biz-tag">{s.tag}</span>
                <span className="biz-metric">{s.metric}</span>
              </div>
              <strong>{s.title}</strong>
              <span className="biz-sample-cta">Run with Prism + {deepMode ? 'DeepSeek' : 'GLM'} →</span>
            </button>
          ))}
        </div>

        {/* Input Composer + Screenshot / Invoice Dropzone */}
        <form
          className="biz-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void runAnalysis();
          }}
        >
          <textarea
            className="biz-textarea"
            rows={3}
            value={taskInput}
            onChange={(e) => setTaskInput(e.target.value)}
            placeholder="Paste a customer complaint, overdue invoice details, vendor quote, GST bill, or corporate inquiry — kili computes real ₹/GST math, risk scores, WhatsApp/Gmail drafts & a printable HTML or CSV deliverable…"
          />

          {imageDataUrl && (
            <div className="biz-attach-preview">
              <img src={imageDataUrl} alt="Attached business document" />
              <div className="biz-attach-meta">
                <strong>{imageName || 'Attached screenshot'}</strong>
                <span>Clef 27B + gemma4 OCR ready · ≤960px JPEG</span>
              </div>
              <button
                type="button"
                className="icon-tiny"
                onClick={() => {
                  setImageDataUrl(null);
                  setImageName('');
                }}
                aria-label="Remove attachment"
              >
                <CloseIcon />
              </button>
            </div>
          )}

          {uploadError && <p className="micro-error">{uploadError}</p>}

          <div className="biz-composer-bar">
            <div className="biz-composer-left">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void handleFilePick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn-ghost-xs"
                onClick={() => fileRef.current?.click()}
              >
                + Attach Bill / Quote Screenshot
              </button>
              <span className="biz-stack-hint">Prism · Clef 27B · gemma4 · {deepMode ? 'DeepSeek v4.1' : 'GLM 5.3'}</span>
            </div>

            <button
              type="submit"
              className="btn-primary-sm biz-run-btn"
              disabled={running || (!taskInput.trim() && !imageDataUrl)}
            >
              <span>{running ? 'Analyzing…' : 'Analyze & Execute'}</span>
              <ArrowRightIcon />
            </button>
          </div>
        </form>

        {/* Loading State */}
        {running && (
          <div className="biz-loading">
            <span className="zbar-dot is-live" />
            <span>
              Running <strong>Sarvam Prism</strong> triage
              {imageDataUrl ? ' + Clef 27B visual check + gemma4 OCR' : ''} +{' '}
              <strong>{deepMode ? 'DeepSeek v4.1' : 'GLM 5.3'}</strong> ₹/GST analysis &amp; deliverable generation…
            </span>
          </div>
        )}

        {/* Executive Analysis Result */}
        {result && !running && (
          <article className="biz-result">
            {/* Calibrated Prism / Clef Risk Strip */}
            {(result.triage || result.clefCheck) && (
              <div className="biz-triage-strip">
                {result.triage && (
                  <>
                    <div className="biz-kpi">
                      <span className="biz-kpi-label">CATEGORY</span>
                      <strong className="biz-kpi-val">
                        {CATEGORY_LABELS[result.triage.category] || result.triage.category}
                      </strong>
                      <small>{Math.round(result.triage.categoryConfidence * 100)}% Prism conf.</small>
                    </div>
                    <div className={`biz-kpi ${triageTone(result.triage.urgencyPct)}`}>
                      <span className="biz-kpi-label">URGENCY</span>
                      <strong className="biz-kpi-val">{result.triage.urgencyPct}%</strong>
                      <div className="biz-bar"><i style={{ width: `${result.triage.urgencyPct}%` }} /></div>
                    </div>
                    <div className={`biz-kpi ${triageTone(result.triage.revenueRiskPct)}`}>
                      <span className="biz-kpi-label">₹ REVENUE RISK</span>
                      <strong className="biz-kpi-val">{result.triage.revenueRiskPct}%</strong>
                      <div className="biz-bar"><i style={{ width: `${result.triage.revenueRiskPct}%` }} /></div>
                    </div>
                    <div className={`biz-kpi ${triageTone(result.triage.churnRiskPct)}`}>
                      <span className="biz-kpi-label">CHURN RISK</span>
                      <strong className="biz-kpi-val">{result.triage.churnRiskPct}%</strong>
                      <div className="biz-bar"><i style={{ width: `${result.triage.churnRiskPct}%` }} /></div>
                    </div>
                  </>
                )}
                {result.clefCheck && (
                  <div className={`biz-kpi ${result.clefCheck.flag === 'clean' ? 'is-low' : 'is-high'}`}>
                    <span className="biz-kpi-label">CLEF 27B DOC CHECK</span>
                    <strong className="biz-kpi-val">
                      {CLEF_FLAG_LABELS[result.clefCheck.flag] || result.clefCheck.flag}
                    </strong>
                    <small>{result.clefCheck.confidence}% visual conf.</small>
                  </div>
                )}
              </div>
            )}

            {/* Headline + Money Impact */}
            <header className="biz-res-head">
              <div>
                <div className="biz-res-meta">
                  {result.model && <em className="meta-pill is-model">{result.model}</em>}
                  {typeof result.latencyMs === 'number' && (
                    <em className="meta-pill is-dim">{(result.latencyMs / 1000).toFixed(1)}s</em>
                  )}
                  {result.deliverable && (
                    <em className="meta-pill">Saved · {result.deliverable.filename}</em>
                  )}
                </div>
                <h2 className="biz-res-title">{result.headline}</h2>
              </div>
              {result.moneyImpact && (
                <div className="biz-money-pill">
                  <span>IMPACT</span>
                  <strong>{result.moneyImpact}</strong>
                </div>
              )}
            </header>

            {/* Optional Reasoning & OCR Drawers */}
            {(result.thinking || result.extractedText) && (
              <details className="think-drawer">
                <summary>
                  Inspect {result.extractedText ? 'OCR text & ' : ''}reasoning
                  {result.reasoningTokens ? ` · ${result.reasoningTokens} tok` : ''}
                </summary>
                {result.extractedText && (
                  <p className="think-text"><strong>gemma4 OCR:</strong> {result.extractedText}</p>
                )}
                {result.thinking && <p className="think-text">{result.thinking}</p>}
              </details>
            )}

            {/* Deep Executive Summary & Exact Math Tables */}
            {result.summary && (
              <div className="biz-summary-box">
                <RichAnswer text={result.summary} />
              </div>
            )}

            {/* Red Flags & Next Steps */}
            {(result.redFlags.length > 0 || result.nextSteps.length > 0) && (
              <div className="biz-two-col">
                <div className="biz-subcard is-risk">
                  <span className="section-label">RED FLAGS &amp; MISSING INFO</span>
                  <ul>
                    {result.redFlags.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div className="biz-subcard is-plan">
                  <span className="section-label">RECOMMENDED NEXT STEPS</span>
                  <ol>
                    {result.nextSteps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                </div>
              </div>
            )}

            {/* Ready-to-Send Action Cards */}
            <div className="biz-actions-grid">
              {result.whatsappDraft && (
                <div className="biz-action-card">
                  <div className="biz-action-head">
                    <span className="section-label">WHATSAPP DRAFT</span>
                    <div className="biz-action-btns">
                      <button
                        type="button"
                        className="btn-ghost-xs"
                        onClick={() => void copyText('wa', result.whatsappDraft)}
                      >
                        {copiedKey === 'wa' ? 'Copied!' : 'Copy'}
                      </button>
                      <a
                        className="btn-emerald-sm"
                        href={buildWhatsAppUrl(result.whatsappDraft)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open WhatsApp ↗
                      </a>
                    </div>
                  </div>
                  <p className="biz-draft-body">{result.whatsappDraft}</p>
                </div>
              )}

              {result.emailDraft && (
                <div className="biz-action-card">
                  <div className="biz-action-head">
                    <span className="section-label">EMAIL DRAFT</span>
                    <div className="biz-action-btns">
                      <button
                        type="button"
                        className="btn-ghost-xs"
                        onClick={() =>
                          void copyText(
                            'email',
                            `Subject: ${result.emailDraft!.subject}\n\n${result.emailDraft!.body}`,
                          )
                        }
                      >
                        {copiedKey === 'email' ? 'Copied!' : 'Copy'}
                      </button>
                      <a
                        className="btn-primary-sm"
                        href={buildGmailDraftUrl(result.emailDraft)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open Gmail Draft ↗
                      </a>
                    </div>
                  </div>
                  <div className="biz-email-subject">
                    <strong>Sub:</strong> {result.emailDraft.subject}
                  </div>
                  <p className="biz-draft-body">{result.emailDraft.body}</p>
                </div>
              )}
            </div>

            {/* Real Saved Deliverable (.html print-to-PDF or .csv spreadsheet) */}
            {result.deliverable && (
              <div className="biz-deliv-bar">
                <div className="biz-deliv-info">
                  <span className="biz-tag">
                    {result.deliverable.isCsv ? 'CSV SPREADSHEET' : 'PRINT-READY HTML / PDF'}
                  </span>
                  <strong>{result.deliverable.filename}</strong>
                  <small>{result.deliverable.summary}</small>
                </div>
                <div className="biz-action-btns">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => downloadDeliverable(result.deliverable!)}
                  >
                    Download
                  </button>
                  <button
                    type="button"
                    className="btn-primary-sm"
                    onClick={() => previewDeliverable(result.deliverable!)}
                  >
                    {result.deliverable.isCsv ? 'Export CSV' : 'Open Deliverable ↗'}
                  </button>
                </div>
              </div>
            )}

            <div className="biz-follow-row">
              <button
                type="button"
                className="btn-ghost-xs"
                onClick={() =>
                  onOpenFollowUp(
                    `Follow up on "${result.headline}" (${result.moneyImpact || 'recent business case'}): help me prepare for possible pushback or negotiate a stronger outcome.`,
                  )
                }
              >
                Ask follow-up in Chief of Staff →
              </button>
              <button
                type="button"
                className="btn-ghost-xs"
                onClick={() => onSpeak(result.spokenBrief || result.headline)}
              >
                <VolumeOnIcon /> Replay Voice Brief
              </button>
            </div>
          </article>
        )}

        {!result && !running && (
          <div className="biz-empty">
            <span className="section-label">ZERO-FLUFF SMB OPERATIONS</span>
            <h3>Turn messy invoices, quotes, and customer disputes into numbers, drafts &amp; files.</h3>
            <p>
              Click any sample case above or drop a screenshot of a supplier quote / WhatsApp complaint.{' '}
              <strong>Sarvam Prism</strong> scores urgency &amp; ₹ risk in ~300ms, <strong>Clef 27B</strong> flags
              hidden charges, and <strong>{coachName}</strong> briefs you aloud in 11 Indian languages.
            </p>
          </div>
        )}
      </section>

      {/* Right Column — Round Simli Talking Avatar Orb / Aura Halo */}
      <aside className="biz-side">
        <JarvisAvatar
          name={coachName}
          gender={coachGender}
          visualMode={visualMode}
          mood={mood}
          speaking={speaking}
          listening={listening}
          hearing={hearing}
          thinking={running}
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
