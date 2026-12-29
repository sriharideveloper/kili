import { useRef, useState } from 'react';
import type { AvatarVisualMode, CoachGender } from '../data/coachProfiles';
import {
  buildGmailDraftUrl,
  buildWhatsAppUrl,
  type BusinessProfile,
} from '../services/business';
import {
  dbBulkImport,
  dbSeedPreset,
  dbSetFlawStatus,
  type DbState,
} from '../services/dbClient';
import type { JarvisMood } from '../services/jarvis';
import {
  formatInrShort,
  parseCsvToRecords,
  scanPulse,
  type PulseRecord,
  type PulseScanResult,
} from '../services/pulse';
import { getSessionApiKey, unlockVoiceAudio } from '../services/sarvam';
import type { LanguageCode } from '../types';
import {
  ArrowRightIcon,
  CheckIcon,
  MicIcon,
  PopOutIcon,
  SparkIcon,
  VolumeOnIcon,
} from './Icons';
import { InfoTip } from './InfoTip';
import { JarvisAvatar } from './JarvisAvatar';
import { RichAnswer } from './RichAnswer';

interface PulseViewProps {
  db: DbState | null;
  onRefreshDb: () => Promise<void>;
  profile: BusinessProfile;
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
  onGoTab: (tab: 'records' | 'business') => void;
}

const QUICK_ASKS = [
  'How is my shop today?',
  'Who owes me money?',
  'Where am I losing profit?',
];

export function PulseView({
  db,
  onRefreshDb,
  profile,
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
  onGoTab,
}: PulseViewProps) {
  const [question, setQuestion] = useState('');
  const [deep, setDeep] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<PulseScanResult | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [translateLang, setTranslateLang] = useState<string>('hi-IN');
  const [translating, setTranslating] = useState(false);
  const [translatedBrief, setTranslatedBrief] = useState<string | null>(null);

  const handleTranslateBrief = async () => {
    if (!result?.spokenBrief || translating) return;
    setTranslating(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const uk = getSessionApiKey();
      if (uk) headers['x-sarvam-key'] = uk;
      const res = await fetch('/api/translate', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ input: result.spokenBrief, sourceLanguage: 'auto', targetLanguage: translateLang }),
      });
      if (res.ok) {
        const data = (await res.json()) as { translatedText?: string };
        if (data.translatedText) {
          setTranslatedBrief(data.translatedText);
          onSpeak(data.translatedText);
        }
      }
    } finally {
      setTranslating(false);
    }
  };
  const [err, setErr] = useState<string | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);

  const summary = db?.summary || { count: 0, revenue: 0, cost: 0, net: 0, waste: 0, overdue: 0, overdueCount: 0 };
  const activeName = db?.profile?.name || profile.name || 'My Business';
  const flawStates = db?.flawStates || {};

  const handleSeed = async (presetId: 'shop' | 'freelance') => {
    setErr(null);
    await dbSeedPreset(presetId);
    await onRefreshDb();
  };

  const handleCsv = async (file?: File | null) => {
    if (!file) return;
    setErr(null);
    const text = await file.text();
    const rows = parseCsvToRecords(text);
    if (!rows.length) {
      setErr('CSV needs a header row and at least 1 data row.');
      return;
    }
    await dbBulkImport(rows, false);
    await onRefreshDb();
  };

  const runScan = async (overrideQ?: string) => {
    if (scanning) return;
    unlockVoiceAudio();
    const q = (overrideQ ?? question).trim() || 'How is my business doing right now? Highlight the biggest leaks and next action.';
    if (overrideQ) setQuestion(overrideQ);
    setScanning(true);
    setErr(null);

    const res = await scanPulse({
      question: q,
      records: (db?.records || []) as unknown as PulseRecord[],
      presetName: activeName,
      language,
      deep,
      businessProfile: { ...profile, name: activeName, assistantName: coachName },
    });

    setScanning(false);
    setResult(res);
    await onRefreshDb();
    if (res.ok) {
      onAwardXp(res.cached ? 5 : 15);
      onSpeak(res.spokenBrief || res.pulseHeadline);
    } else {
      onSpeak(res.error || 'Could not scan right now.');
    }
  };

  const markFlawDone = async (key: string, rupeeStr: string) => {
    const numMatch = rupeeStr.replace(/,/g, '').match(/[\d]+/);
    const approx = numMatch ? Number(numMatch[0]) : 0;
    await dbSetFlawStatus(key, 'resolved', approx);
    await onRefreshDb();
    onAwardXp(20);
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

  const tone = (pct: number, invert = false) => {
    const v = invert ? 100 - pct : pct;
    return v >= 70 ? 'is-high' : v >= 40 ? 'is-mid' : 'is-low';
  };

  return (
    <div className="pulse-grid">
      <section className="pulse-main">
        {/* Ultra-Simple Header */}
        <div className="pulse-hero">
          <div>
            <div className="simple-title-row">
              <h1 className="pulse-title">How&apos;s {activeName}?</h1>
              <InfoTip
                title="How kili Pulse works"
                lines={[
                  `Database: ${db?.storage?.label || 'Persistent DB'} (${summary.count} real entries)`,
                  'Smart Cache: Repeat checks with unchanged data use 0 tokens (~6ms!).',
                  'Only abnormal/flagged rows are sent to AI — saving ~75% tokens.',
                  `Tokens saved so far: ~${db?.tokenStats?.estimatedTokensSaved || 0} (${db?.tokenStats?.cacheHits || 0} cache hits).`,
                  'AI Stack: Sarvam Prism + GLM 5.3 + Saaras v4 + Bulbul v3 + gemma4 bill OCR.',
                ]}
              />
            </div>
            <p className="simple-sub">Track sales, bills, waste, and overdue cash — ask aloud in English, Hindi, or Malayalam.</p>
          </div>
          <div className="pulse-hero-right">
            <button
              type="button"
              className={`brain-opt biz-deep-btn ${deep ? 'is-active' : ''}`}
              onClick={() => setDeep((d) => !d)}
              title="Toggle deeper reasoning"
            >
              {deep ? 'Deep Mode' : 'Fast'}
            </button>
          </div>
        </div>

        {/* 2 Crisp Real Cards: Your Records + Invoices & Quotes */}
        <div className="pulse-streams is-two">
          <div className={`pulse-stream-card ${summary.count > 0 ? 'is-on' : ''}`}>
            <div className="pulse-stream-head">
              <span className={`pulse-stream-dot ${summary.count > 0 ? 'is-on' : ''}`} />
              <span className="section-label">YOUR RECORDS</span>
              <InfoTip
                title="Real Database"
                lines={[
                  `${summary.count} saved entries in ${db?.storage?.label || 'DB'}.`,
                  'Add/edit/mark-paid inside Records or upload any CSV.',
                  'Exact ₹ math runs deterministically — zero hallucinated numbers.',
                ]}
                align="right"
              />
            </div>
            {summary.count === 0 ? (
              <p className="pulse-cam-empty">No entries yet. Load a sample to try instantly or upload your CSV.</p>
            ) : (
              <div className="pulse-stream-stat-big">
                <strong>{formatInrShort(summary.revenue)}</strong>
                <span>billed</span>
                {summary.overdue > 0 && <em className="is-risk">· {formatInrShort(summary.overdue)} pending</em>}
              </div>
            )}
            <div className="pulse-stream-btns">
              <button type="button" className="pulse-pill-btn" onClick={() => onGoTab('records')}>
                Manage ({summary.count})
              </button>
              <input ref={csvRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { void handleCsv(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="pulse-pill-btn" onClick={() => csvRef.current?.click()}>+ CSV</button>
              {summary.count === 0 && (
                <>
                  <button type="button" className="pulse-pill-btn is-active" onClick={() => void handleSeed('shop')}>Try Shop</button>
                  <button type="button" className="pulse-pill-btn" onClick={() => void handleSeed('freelance')}>Try Freelance</button>
                </>
              )}
            </div>
          </div>

          <div className="pulse-stream-card is-on">
            <div className="pulse-stream-head">
              <span className="pulse-stream-dot is-on" />
              <span className="section-label">INVOICES &amp; QUOTES</span>
              <InfoTip
                title="Generate Real Files"
                lines={[
                  'Turn overdue bills, supplier quotes, or customer complaints into ready replies.',
                  'Exports real print-ready HTML invoices/statements and CSV comparisons.',
                  'Exact Indian GST & margin math included.',
                ]}
                align="right"
              />
            </div>
            <p className="pulse-cam-empty">
              Compare vendor quotes, draft overdue reminders, or build print-ready GST quotations in seconds.
            </p>
            <div className="pulse-stream-btns">
              <button type="button" className="pulse-pill-btn is-active" onClick={() => onGoTab('business')}>
                Open Invoices →
              </button>
              <button type="button" className="pulse-pill-btn" onClick={() => onGoTab('records')}>
                Recent Checks ({db?.scans?.length || 0})
              </button>
            </div>
          </div>
        </div>

        {err && <p className="micro-error">{err}</p>}

        {/* ONE Giant Ask Bar */}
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
            placeholder={`Ask ${coachName}: "How's my shop today?"`}
          />
          <button
            type="button"
            className={`pulse-mic-btn ${liveMicEnabled ? 'is-live' : ''}`}
            onClick={onToggleMic}
            title="Talk hands-free"
            aria-label="Toggle voice mic"
          >
            <MicIcon />
          </button>
          <button type="submit" className="pulse-scan-btn" disabled={scanning}>
            <span>{scanning ? 'Checking…' : 'Check Now'}</span>
            <ArrowRightIcon />
          </button>
        </form>

        <div className="pulse-quick-row">
          {QUICK_ASKS.map((q) => (
            <button key={q} type="button" className="quick-chip" disabled={scanning} onClick={() => void runScan(q)}>
              {q}
            </button>
          ))}
        </div>

        {scanning && (
          <div className="biz-loading">
            <span className="zbar-dot is-live" />
            <span>Checking {summary.count} saved records…</span>
          </div>
        )}

        {/* Clean, Jargon-Free Results */}
        {result && !scanning && (
          <div className="pulse-result">
            <div className="biz-triage-strip">
              <div className={`biz-kpi ${result.shopStatus === 'HEALTHY' ? 'is-low' : result.shopStatus === 'ALERT' ? 'is-high' : 'is-mid'}`}>
                <span className="biz-kpi-label">STATUS</span>
                <strong className="biz-kpi-val">{result.shopStatus}</strong>
              </div>
              {result.prism && (
                <>
                  <div className={`biz-kpi ${tone(result.prism.healthPct, true)}`}>
                    <span className="biz-kpi-label">HEALTH</span>
                    <strong className="biz-kpi-val">{result.prism.healthPct}%</strong>
                    <div className="biz-bar"><i style={{ width: `${result.prism.healthPct}%` }} /></div>
                  </div>
                  <div className={`biz-kpi ${tone(result.prism.bleedRiskPct)}`}>
                    <span className="biz-kpi-label">LEAK RISK</span>
                    <strong className="biz-kpi-val">{result.prism.bleedRiskPct}%</strong>
                    <div className="biz-bar"><i style={{ width: `${result.prism.bleedRiskPct}%` }} /></div>
                  </div>
                </>
              )}
            </div>

            <div className="pulse-res-head">
              <div className="simple-title-row">
                <h2 className="biz-res-title">{result.pulseHeadline}</h2>
                <InfoTip
                  title="Scan Details"
                  lines={[
                    `Engine: ${result.model || 'glm5.3-flash'} (${((result.latencyMs || 0) / 1000).toFixed(2)}s)`,
                    result.cached ? `Served from cache — saved ~${result.tokensSaved || 1850} tokens (0 cost!)` : `Tokens used: ${result.promptTokens || 0} in / ${result.completionTokens || 0} out`,
                    result.prism ? `Prism focus: ${result.prism.topFocus} (${result.prism.focusConfidence}% confidence)` : 'Prism triage ready',
                  ]}
                  align="right"
                />
                {result.cached && <span className="biz-tag">⚡ 0 tokens · cached</span>}
              </div>

              {result.nextMove && (
                <div className="pulse-next-move">
                  <span>DO THIS FIRST</span>
                  <strong>{result.nextMove}</strong>
                </div>
              )}
            </div>

            {result.directAnswer && (
              <div className="biz-summary-box">
                <RichAnswer text={result.directAnswer} />
              </div>
            )}

            {translatedBrief && (
              <div className="biz-summary-box" style={{ borderColor: '#157a41', background: '#f4faf6' }}>
                <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: '#157a41', marginBottom: 4 }}>
                  MAYURA TRANSLATE ({translateLang})
                </div>
                <p style={{ margin: 0, fontSize: 13.5 }}>{translatedBrief}</p>
              </div>
            )}

            {result.flaws.length > 0 && (
              <div className="pulse-flaws-wrap">
                <div className="rail-card-head" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span className="section-label">ISSUES TO FIX ({result.flaws.length})</span>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <select
                      className="field-input"
                      style={{ padding: '3px 6px', fontSize: 11, width: 'auto' }}
                      value={translateLang}
                      onChange={(e) => setTranslateLang(e.target.value)}
                      aria-label="Translate language"
                    >
                      <option value="hi-IN">Hindi</option>
                      <option value="ml-IN">Malayalam</option>
                      <option value="ta-IN">Tamil</option>
                      <option value="te-IN">Telugu</option>
                      <option value="kn-IN">Kannada</option>
                      <option value="bn-IN">Bengali</option>
                      <option value="mr-IN">Marathi</option>
                      <option value="gu-IN">Gujarati</option>
                      <option value="pa-IN">Punjabi</option>
                      <option value="od-IN">Odia</option>
                      <option value="en-IN">English</option>
                    </select>
                    <button type="button" className="btn-ghost-xs" disabled={translating} onClick={() => void handleTranslateBrief()}>
                      {translating ? 'Translating…' : 'Translate (Mayura)'}
                    </button>
                    <button type="button" className="btn-ghost-xs" onClick={() => onSpeak(translatedBrief || result.spokenBrief)}>
                      <VolumeOnIcon /> Listen Again
                    </button>
                  </div>
                </div>
                <div className="pulse-flaws-list">
                  {result.flaws.map((flaw, i) => {
                    const key = flaw.key || `flaw_${i}`;
                    const isDone = flawStates[key]?.status === 'resolved';
                    return (
                      <article key={key} className={`pulse-flaw-card is-${isDone ? 'low' : flaw.severity.toLowerCase()} ${isDone ? 'is-resolved' : ''}`}>
                        <div className="pulse-flaw-top">
                          <div className="pulse-flaw-badges">
                            <span className="biz-tag">{isDone ? 'FIXED' : flaw.stream}</span>
                            {!isDone && <span className={`pulse-sev is-${flaw.severity.toLowerCase()}`}>{flaw.severity}</span>}
                          </div>
                          {flaw.rupeeImpact && <strong className="pulse-rupee">{flaw.rupeeImpact}</strong>}
                        </div>
                        <h3>{flaw.title}</h3>
                        <p className="pulse-evidence">{flaw.evidence}</p>
                        <div className="pulse-fix-row">
                          <span><strong>Fix:</strong> {flaw.fixAction}</span>
                          <div className="biz-action-btns">
                            {!isDone && (
                              <button type="button" className="btn-ghost-xs" onClick={() => void markFlawDone(key, flaw.rupeeImpact)}>
                                <CheckIcon /> Mark Fixed
                              </button>
                            )}
                            {flaw.whatsappDraft && (
                              <>
                                <button type="button" className="btn-ghost-xs" onClick={() => void copyWa(i, flaw.whatsappDraft!)}>
                                  {copiedIdx === i ? 'Copied!' : 'Copy WA'}
                                </button>
                                <a className="btn-emerald-sm" href={buildWhatsAppUrl(flaw.whatsappDraft)} target="_blank" rel="noreferrer">
                                  WhatsApp ↗
                                </a>
                              </>
                            )}
                            {(flaw.emailSubject || flaw.emailBody) && (
                              <a
                                className="btn-primary-sm"
                                href={buildGmailDraftUrl({ to: '', subject: flaw.emailSubject || flaw.title, body: flaw.emailBody || flaw.fixAction })}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Gmail ↗
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {!result && !scanning && (
          <div className="biz-empty">
            <h3>Simple daily check for your shop or studio.</h3>
            <p>
              {summary.count === 0
                ? 'Start by clicking Try Shop / Try Freelance above, uploading a CSV, or adding your first sale inside Records.'
                : `Hit Check Now — ${coachName} inspects all ${summary.count} saved entries in your database and tells you exactly what needs attention first.`}
            </p>
          </div>
        )}
      </section>

      {/* Right — Clean Talking Companion */}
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

        <button type="button" className={`btn-lipsync-sleek ${simliIsLive ? 'is-live' : ''}`} onClick={onToggleLipSync}>
          <SparkIcon />
          <span>
            {simliIsLive
              ? 'Live Lip-Sync On · Stop'
              : simliStatus === 'connecting'
                ? 'Connecting Video…'
                : 'Turn On Video Avatar'}
          </span>
        </button>

        <div className="avatar-actions-pair">
          <button type="button" className="btn-secondary" onClick={onTogglePopOut}>
            <PopOutIcon />
            <span>{pipOpen ? 'Close' : 'Pop Out'}</span>
          </button>
          <button type="button" className={`btn-secondary ${liveMicEnabled ? 'is-live' : ''}`} onClick={onToggleMic}>
            <MicIcon />
            <span>{liveMicEnabled ? 'Mic Live' : 'Talk Live'}</span>
          </button>
        </div>

        {simliError && <p className="micro-error">{simliError}</p>}
      </aside>
    </div>
  );
}
