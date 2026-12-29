import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BusinessDeskView } from './components/BusinessDeskView';
import { CompanySwitcher } from './components/CompanySwitcher';
import { DesktopAgentView } from './components/DesktopAgentView';
import { FloatingCompanion } from './components/FloatingCompanion';
import {
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  EyeIcon,
  MicIcon,
  PopOutIcon,
  SettingsIcon,
  SparkIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './components/Icons';
import { JarvisAvatar } from './components/JarvisAvatar';
import { KiliLogo } from './components/KiliLogo';
import { LandingPage } from './components/LandingPage';
import { LoginModal } from './components/LoginModal';
import { PulseView } from './components/PulseView';
import { RecordsView } from './components/RecordsView';
import { RichAnswer } from './components/RichAnswer';
import { WorkspaceView } from './components/WorkspaceView';
import {
  AVATAR_MAP,
  COACH_PERSONALITIES,
  COACH_VOICES,
  getVoicePreviewLine,
  loadCoachProfile,
  saveCoachProfile,
  SUPPORTED_LANGUAGES,
  type CoachGender,
  type CoachProfile,
} from './data/coachProfiles';
import { playCheckpointChime, playDropLaunch, playPrismAlert, playSafeLandingFanfare } from './engine/sfx';
import { useCameraPresence } from './hooks/useCameraPresence';
import { useLiveVoice } from './hooks/useLiveVoice';
import { useSimliAvatar } from './hooks/useSimliAvatar';
import {
  loadBusinessProfile,
  saveBusinessProfile,
  type BusinessProfile,
} from './services/business';
import {
  fetchAuthMe,
  fetchCompanies,
  fetchDbState,
  fetchQuota,
  getActiveCompanyId,
  setActiveCompanyId,
  type AuthMe,
  type CompanyInfo,
  type DbState,
  type QuotaStatus,
} from './services/dbClient';
import {
  fetchAuditLog,
  sendJarvisMessage,
  submitShellApproval,
  triggerGlobalStop,
  type AuditEntry,
  type JarvisActionType,
  type JarvisBrainMode,
  type JarvisMood,
  type JarvisPrismInfo,
  type JarvisSkydiveCard,
  type JarvisToolTraceItem,
  type PendingShellApproval,
} from './services/jarvis';
import {
  fetchServerStatus,
  getSessionApiKey,
  setSessionApiKey,
  speakCue,
  unlockVoiceAudio,
} from './services/sarvam';
import {
  getFaceIdForGender,
  getSessionSimliKey,
  loadSimliSettings,
  saveSimliSettings,
  setSessionSimliKey,
  type SimliSettings,
} from './services/simliConfig';
import { emergencyStop, fetchSkydiveHealth, type CompiledPlaybook, type SkydiveMode } from './services/skydive';
import type { CoachMessage, LanguageCode } from './types';

type ActiveTab = 'pulse' | 'records' | 'business' | 'companion' | 'workspace' | 'desktop';

interface FeedItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  answer?: string;
  action?: JarvisActionType;
  prism?: JarvisPrismInfo | null;
  thinking?: string;
  reasoningTokens?: number;
  toolTrace?: JarvisToolTraceItem[];
  model?: string;
  latencyMs?: number;
  summary?: string;
  targetUrl?: string;
  previewUrl?: string;
  card?: JarvisSkydiveCard;
  pendingShellApproval?: PendingShellApproval;
  usedVision?: boolean;
  ts: number;
}

interface ParkedThought {
  id: string;
  note: string;
  ts: number;
}

interface FocusStats {
  xp: number;
  streak: number;
  completed: number;
}

const STATS_KEY = 'kili_jarvis_stats_v1';
const PARK_KEY = 'kili_jarvis_parking_v1';
const ANCHOR_KEY = 'kili_jarvis_anchor_v1';
const PLAYBOOKS_KEY = 'kili_skydive_playbooks_v1';
const FEED_KEY = 'kili_feed_v2';

const QUICK_ACTIONS = [
  { label: 'Analyze Skydive vs ₹20k', kind: 'jarvis' as const, prompt: 'I have a ₹20,000 budget and 1 weekend from Bengaluru. Should I skydive in Mysore or do something smarter? Research real prices and give honest trade-offs.' },
  { label: 'Gmail in Chrome', kind: 'jarvis' as const, prompt: 'Open Gmail in my Chrome browser' },
  { label: 'Draw Ronaldo in Paint', kind: 'jarvis' as const, prompt: 'Draw Cristiano Ronaldo in his #7 jersey in MS Paint' },
  { label: 'Critique my workspace', kind: 'jarvis' as const, prompt: 'Check the files in my agent_workspace, read the most interesting one, and give me 3 sharp concrete improvements.' },
  { label: 'Skydive v2 Pilot ↗', kind: 'desktop' as const, prompt: 'Inspect my screen, use CDP or Win32 controls, and complete my next step.' },
  { label: 'Write & run Python', kind: 'jarvis' as const, prompt: 'Write a Python script fib.py that prints the first 12 Fibonacci numbers and their sum, run it to verify output, and tell me the result.' },
];

const TIMER_PRESETS = [5, 10, 25];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('pulse');
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>(() => loadBusinessProfile());
  const [db, setDb] = useState<DbState | null>(null);
  const [auth, setAuth] = useState<AuthMe>({ authenticated: false, user: null, googleClientId: null, emailProviderConfigured: false });
  const [authChecked, setAuthChecked] = useState(false);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [companies, setCompanies] = useState<CompanyInfo[]>([{ id: 'main', name: 'My Business', industry: 'SMB' }]);
  const [activeCompanyId, setActiveCompanyIdState] = useState<string>(() => getActiveCompanyId());
  const [trialInfo, setTrialInfo] = useState<{ active: boolean; daysLeft: number; dailyLimit: number }>({
    active: true,
    daysLeft: 10,
    dailyLimit: 15,
  });
  const [loginOpen, setLoginOpen] = useState(false);
  const [coach, setCoach] = useState<CoachProfile>(() => loadCoachProfile());
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [muted, setMuted] = useState(false);
  const [liveMicEnabled, setLiveMicEnabled] = useState(false);
  const [brainMode, setBrainMode] = useState<JarvisBrainMode>('auto');
  const [strictSafety, setStrictSafety] = useState(false);
  const [autoScreen, setAutoScreen] = useState(true);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);

  const [serverReady, setServerReady] = useState(false);
  const [byokWizardOpen, setByokWizardOpen] = useState(false);
  const [desktopAvailable, setDesktopAvailable] = useState(false);
  const [desktopRunning, setDesktopRunning] = useState(false);
  const [pendingDesktopGoal, setPendingDesktopGoal] = useState<string | null>(null);

  const [simliServerReady, setSimliServerReady] = useState(false);
  const [simliDefaults, setSimliDefaults] = useState<{ female?: string; male?: string }>({});
  const [simliSettings, setSimliSettings] = useState<SimliSettings>(() => loadSimliSettings());
  const [simliKeyDraft, setSimliKeyDraft] = useState(() => getSessionSimliKey());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [parkingOpen, setParkingOpen] = useState(false);
  const [byokDraft, setByokDraft] = useState(() => getSessionApiKey());

  const [mood, setMood] = useState<JarvisMood>('warm');
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [caption, setCaption] = useState('Ready beside your screen. Ask me to act, park a thought, or steer your desktop.');
  const [audioSource, setAudioSource] = useState<'bulbul' | 'browser' | 'silent' | null>(null);
  const stopSpeakRef = useRef<(() => void) | null>(null);

  const [activeAnchor, setActiveAnchor] = useState<string>(() =>
    loadJson<string>(ANCHOR_KEY, 'Pick one 2-minute step to start right now'),
  );
  const [anchorDraft, setAnchorDraft] = useState('');
  const [editingAnchor, setEditingAnchor] = useState(false);
  const [timerPresetMin, setTimerPresetMin] = useState(10);
  const [remainingSec, setRemainingSec] = useState(10 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  const [stats, setStats] = useState<FocusStats>(() => loadJson<FocusStats>(STATS_KEY, { xp: 0, streak: 1, completed: 0 }));
  const [parkingLot, setParkingLot] = useState<ParkedThought[]>(() => loadJson<ParkedThought[]>(PARK_KEY, []));
  const [playbooks, setPlaybooks] = useState<CompiledPlaybook[]>(() => loadJson<CompiledPlaybook[]>(PLAYBOOKS_KEY, []));

  const [input, setInput] = useState('');
  const [feed, setFeed] = useState<FeedItem[]>(() => {
    const saved = loadJson<FeedItem[]>(FEED_KEY, []);
    if (Array.isArray(saved) && saved.length > 0) return saved.slice(-40);
    return [
      {
        id: 'welcome',
        role: 'assistant',
        text: `Hey, I'm ${loadCoachProfile().name}. Talk to me here, pop me out beside your apps, or switch to Desktop for Open Skydive screen guidance, click approvals, and automation.`,
        action: 'none',
        ts: Date.now(),
      },
    ];
  });

  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const [screenActive, setScreenActive] = useState(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const cam = useCameraPresence();

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const simliBoxRef = useRef<HTMLDivElement | null>(null);
  const level = Math.floor(stats.xp / 100) + 1;

  useEffect(() => saveCoachProfile(coach), [coach]);
  useEffect(() => saveBusinessProfile(businessProfile), [businessProfile]);
  useEffect(() => saveSimliSettings(simliSettings), [simliSettings]);
  useEffect(() => {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch { /* ignore */ }
  }, [stats]);
  useEffect(() => {
    try { localStorage.setItem(PARK_KEY, JSON.stringify(parkingLot)); } catch { /* ignore */ }
  }, [parkingLot]);
  useEffect(() => {
    try { localStorage.setItem(ANCHOR_KEY, JSON.stringify(activeAnchor)); } catch { /* ignore */ }
  }, [activeAnchor]);
  useEffect(() => {
    try { localStorage.setItem(PLAYBOOKS_KEY, JSON.stringify(playbooks)); } catch { /* ignore */ }
  }, [playbooks]);
  useEffect(() => {
    try { localStorage.setItem(FEED_KEY, JSON.stringify(feed.slice(-40))); } catch { /* ignore */ }
  }, [feed]);

  const refreshDb = useCallback(async () => {
    const [state, q] = await Promise.all([fetchDbState(), fetchQuota()]);
    if (state) setDb(state);
    if (q) setQuota(q);
  }, []);

  const refreshAuthAndDb = useCallback(async () => {
    const me = await fetchAuthMe();
    setAuth(me);
    setAuthChecked(true);
    if (me.authenticated) {
      const comps = await fetchCompanies();
      setCompanies(comps);
      const current = getActiveCompanyId();
      const valid = comps.find((c) => c.id === current) || comps[0];
      if (valid) {
        setActiveCompanyId(valid.id);
        setActiveCompanyIdState(valid.id);
        setBusinessProfile((prev) => ({ ...prev, name: valid.name, industry: valid.industry || prev.industry }));
      }
      await refreshDb();
    } else {
      setDb(null);
      setQuota(null);
    }
  }, [refreshDb]);

  useEffect(() => {
    void refreshAuthAndDb();
  }, [refreshAuthAndDb]);

  // Keep Web Audio unlocked on any user interaction so Bulbul v3 voice is always audible
  useEffect(() => {
    const onUnlock = () => unlockVoiceAudio();
    window.addEventListener('pointerdown', onUnlock, { passive: true });
    window.addEventListener('keydown', onUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onUnlock);
      window.removeEventListener('keydown', onUnlock);
    };
  }, []);

  useEffect(() => {
    void fetchServerStatus().then((st) => {
      const ok = Boolean(st.ok && st.sarvamConfigured);
      setServerReady(ok);
      if (st.trial) {
        setTrialInfo({
          active: st.trial.active,
          daysLeft: st.trial.daysLeft,
          dailyLimit: st.trial.dailyLimit,
        });
      }
      // Do NOT force BYOK wizard while hosted free 10-day Sarvam window is active
      if (!ok && !getSessionApiKey() && st.trial && !st.trial.active) {
        setByokWizardOpen(true);
      }
      setSimliServerReady(Boolean(st.simli?.configured));
      setSimliDefaults({
        female: st.simli?.defaultFaceFemale,
        male: st.simli?.defaultFaceMale,
      });
    });
  }, []);

  useEffect(() => {
    if (!auth.authenticated) return;
    void fetchSkydiveHealth().then((sh) => {
      setDesktopAvailable(Boolean(sh.desktop?.desktopControlAvailable));
    });
  }, [auth.authenticated]);

  const activeSimliFaceId =
    getFaceIdForGender(simliSettings, coach.gender) ||
    (coach.gender === 'male' ? simliDefaults.male : simliDefaults.female) ||
    '';

  const simli = useSimliAvatar({
    gender: coach.gender,
    faceId: activeSimliFaceId,
    muted,
    onSpeakingChange: (v) => setSpeaking(v),
  });

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [feed.length, thinking]);

  useEffect(() => {
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, []);

  const refreshAudit = useCallback(async () => {
    setAuditLog(await fetchAuditLog());
  }, []);

  useEffect(() => {
    if (auditOpen) void refreshAudit();
  }, [auditOpen, refreshAudit]);

  // Global Esc kill-switch across both Companion shells & Open Skydive
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (thinking || desktopRunning)) {
        void triggerGlobalStop();
        stopSpeakRef.current?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [thinking, desktopRunning]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playSafeLandingFanfare(muted);
          setMood('excited');
          setCaption('Sprint complete. Take a breath and grab water.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, muted]);

  useEffect(() => () => screenStream?.getTracks().forEach((t) => t.stop()), [screenStream]);

  const speak = useCallback(
    async (text: string, overrideSpeaker?: string) => {
      stopSpeakRef.current?.();
      if (simli.isLive) simli.clearSpeech();
      setCaption(text);
      const stopFn = await speakCue({
        text,
        language,
        speaker: overrideSpeaker || coach.speaker,
        muted,
        useServer: serverReady,
        onStart: () => setSpeaking(true),
        onEnd: () => { if (!simli.isLive) setSpeaking(false); },
        onSource: (src) => setAudioSource(src),
        onAudioBytes: simli.isLive ? (bytes) => simli.sendWavBytes(bytes) : undefined,
      });
      stopSpeakRef.current = stopFn;
    },
    [language, coach.speaker, muted, serverReady, simli.isLive, simli.clearSpeech, simli.sendWavBytes],
  );

  const captureScreenSnapshot = useCallback((): string | null => {
    const video = screenVideoRef.current;
    if (!video || !screenStream || video.readyState < 2 || !video.videoWidth) return null;
    const targetW = 768;
    const targetH = Math.max(300, Math.round((video.videoHeight / video.videoWidth) * targetW));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', 0.72).split(',')[1] || null;
  }, [screenStream]);

  const toggleScreenGlance = useCallback(async () => {
    unlockVoiceAudio();
    if (screenActive && screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      setScreenStream(null);
      setScreenActive(false);
      if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCaption('Screen glance is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 2 } }, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      screenVideoRef.current = video;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenStream(null);
        setScreenActive(false);
      });
      setScreenStream(stream);
      setScreenActive(true);
      playDropLaunch(muted);
      setCaption('Screen glance enabled — ask anything about what is open.');
    } catch {
      setCaption('Screen glance cancelled.');
    }
  }, [screenActive, screenStream, muted]);

  const historyForApi = useMemo<CoachMessage[]>(
    () =>
      feed
        .filter((f) => f.id !== 'welcome')
        .slice(-12)
        .map((f) => ({ role: f.role, content: f.answer || f.text })),
    [feed],
  );

  const awardXp = useCallback((amount: number) => {
    setStats((s) => ({ ...s, xp: s.xp + amount }));
  }, []);

  const awardAnchorComplete = useCallback(() => {
    playSafeLandingFanfare(muted);
    setTimerRunning(false);
    setMood('excited');
    setStats((s) => ({ xp: s.xp + 25, streak: s.streak + 1, completed: s.completed + 1 }));
    void speak('Anchor complete — plus 25 XP. Take one calm breath.');
  }, [muted, speak]);

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || thinking) return;
      unlockVoiceAudio();

      setFeed((prev) => [...prev.slice(-20), { id: `u-${Date.now()}`, role: 'user', text, ts: Date.now() }]);
      setThinking(true);
      setMood('focused');
      setCaption('Thinking…');

      const snap = screenActive ? captureScreenSnapshot() : null;
      const camSnap = cam.enabled ? cam.captureSnapshot() : null;
      const res = await sendJarvisMessage({
        message: text,
        language,
        coach,
        brainMode,
        strictSafety,
        autoScreen,
        activeAnchor,
        parkingLot: parkingLot.map((p) => p.note),
        stats,
        history: historyForApi,
        imageBase64: snap,
        cameraBase64: camSnap,
      });

      setThinking(false);
      setMood(res.mood);

      if (res.action === 'delegate_desktop' && res.desktopGoal) {
        setActiveTab('desktop');
        setPendingDesktopGoal(res.desktopGoal);
      } else if (res.action === 'park_thought') {
        const noteText = res.note?.trim() || text;
        setParkingLot((prev) => [{ id: `p-${Date.now()}`, note: noteText, ts: Date.now() }, ...prev].slice(0, 20));
        setParkingOpen(true);
        playPrismAlert(muted);
      } else if (res.action === 'set_anchor' && res.anchor) {
        setActiveAnchor(res.anchor);
        setRemainingSec(timerPresetMin * 60);
        setTimerRunning(true);
        playDropLaunch(muted);
      } else if (res.action === 'anchor_done') {
        playSafeLandingFanfare(muted);
        setStats((s) => ({ xp: s.xp + 25, streak: s.streak + 1, completed: s.completed + 1 }));
        setTimerRunning(false);
      } else if (
        res.action === 'booking_card' ||
        res.action === 'open_app' ||
        res.action === 'open_in_ide' ||
        res.action === 'write_code' ||
        res.action === 'run_code' ||
        res.action === 'draw_in_paint' ||
        res.action === 'draft_email'
      ) {
        playCheckpointChime(1, muted);
        awardXp(10);
      }

      setFeed((prev) => [
        ...prev.slice(-24),
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.spoken,
          answer: res.answer,
          action: res.action,
          prism: res.prism,
          thinking: res.thinking,
          reasoningTokens: res.reasoningTokens,
          toolTrace: res.toolTrace,
          model: res.model,
          latencyMs: res.latencyMs,
          summary: res.result?.summary,
          targetUrl: res.result?.target,
          previewUrl: res.result?.previewUrl,
          card: res.result?.card,
          pendingShellApproval: res.pendingShellApproval,
          usedVision: res.usedVision,
          ts: Date.now(),
        },
      ]);
      void speak(res.spoken);
    },
    [thinking, screenActive, captureScreenSnapshot, cam.enabled, cam.captureSnapshot, language, coach, brainMode, strictSafety, autoScreen, activeAnchor, parkingLot, stats, historyForApi, muted, timerPresetMin, awardXp, speak],
  );

  const handleShellApproval = useCallback(
    async (itemId: string, approval: PendingShellApproval, approved: boolean) => {
      setFeed((prev) => prev.map((m) => (m.id === itemId ? { ...m, pendingShellApproval: undefined } : m)));
      const res = await submitShellApproval(approval.id, approved);
      const text = approved
        ? `${res.summary}${res.stdout ? `\n\n\`\`\`\n${res.stdout}\n\`\`\`` : ''}${res.stderr ? `\n\nStderr:\n\`\`\`\n${res.stderr}\n\`\`\`` : ''}`
        : 'Command cancelled.';
      setFeed((prev) => [
        ...prev,
        {
          id: `sh-${Date.now()}`,
          role: 'assistant',
          text: res.summary,
          answer: text,
          action: 'run_code',
          ts: Date.now(),
        },
      ]);
      void speak(res.summary);
    },
    [speak],
  );

  const runInDesktop = useCallback((goalText: string) => {
    setActiveTab('desktop');
    setPendingDesktopGoal(goalText);
  }, []);

  const handleSavePlaybook = useCallback((pb: { title: string; description: string; goalTemplate: string; mode: SkydiveMode }) => {
    setPlaybooks((prev) => [
      { id: `pb-${Date.now()}`, createdAt: Date.now(), ...pb },
      ...prev.slice(0, 15),
    ]);
  }, []);

  const { liveState, micError, level: micLevel } = useLiveVoice({
    enabled: liveMicEnabled,
    speaking,
    language,
    useSaaras: serverReady,
    // Disable aggressive speaker-triggered barge-in while Simli WebRTC plays so Lina NEVER cuts herself off!
    allowBargeIn: !simli.isLive,
    onBargeIn: () => {
      stopSpeakRef.current?.();
      if (simli.isLive) simli.clearSpeech();
      setSpeaking(false);
    },
    onUtterance: (transcript) => {
      if (activeTab === 'desktop') runInDesktop(transcript);
      else void sendPrompt(transcript);
    },
  });

  const handleSwapGender = useCallback((nextGender?: CoachGender) => {
    unlockVoiceAudio();
    setCoach((prev) => {
      const g: CoachGender = nextGender || (prev.gender === 'female' ? 'male' : 'female');
      if (g === prev.gender) return prev;
      const firstVoice = COACH_VOICES.find((v) => v.gender === g)?.id || (g === 'female' ? 'priya' : 'shubh');
      const isDefault =
        prev.name === AVATAR_MAP.female.defaultName || prev.name === AVATAR_MAP.male.defaultName;
      return {
        ...prev,
        gender: g,
        speaker: firstVoice,
        name: isDefault ? AVATAR_MAP[g].defaultName : prev.name,
      };
    });
    playCheckpointChime(0, muted);
  }, [muted]);

  const handleLipSyncClick = useCallback(() => {
    unlockVoiceAudio();
    if (simli.isLive || simli.status === 'connecting') {
      void simli.stop();
      return;
    }
    const hasKey = Boolean(getSessionSimliKey());
    if (!hasKey || !activeSimliFaceId) {
      setSettingsOpen(true);
      setCaption('Simli video avatar is 100% BYOK — paste your own Simli API key (50 free min/mo at app.simli.com).');
      window.setTimeout(() => simliBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      return;
    }
    void simli.connect();
  }, [simli, simliServerReady, activeSimliFaceId]);

  const togglePopOutPiP = useCallback(async () => {
    unlockVoiceAudio();
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
      return;
    }
    const docPip = (window as unknown as {
      documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
    }).documentPictureInPicture;
    if (!docPip) {
      setCaption('Document Picture-in-Picture requires Chrome or Edge on desktop.');
      return;
    }
    try {
      const win = await docPip.requestWindow({ width: 300, height: 420 });
      setPipWindow(win);
      playDropLaunch(muted);
    } catch {
      setCaption('Pop-out window was cancelled.');
    }
  }, [pipWindow, muted]);

  // Auto pop-out floating companion on the first user gesture when autoPopOut is ON
  const autoPopAttemptedRef = useRef(false);
  useEffect(() => {
    if (!coach.autoPopOut || autoPopAttemptedRef.current || pipWindow) return;
    const onFirstGesture = () => {
      if (autoPopAttemptedRef.current) return;
      autoPopAttemptedRef.current = true;
      const docPip = (window as unknown as {
        documentPictureInPicture?: { requestWindow: (opts: { width: number; height: number }) => Promise<Window> };
      }).documentPictureInPicture;
      if (docPip && window.innerWidth >= 900) {
        void docPip
          .requestWindow({ width: 300, height: 420 })
          .then((win) => setPipWindow(win))
          .catch(() => {});
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstGesture);
  }, [coach.autoPopOut, pipWindow]);

  const toggleVisualMode = useCallback(() => {
    setCoach((prev) => ({
      ...prev,
      visualMode: prev.visualMode === 'avatar' ? 'halo' : 'avatar',
    }));
  }, []);

  const totalSec = timerPresetMin * 60;
  const ringRadius = 32;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - (totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0));
  const filteredVoices = COACH_VOICES.filter((v) => v.gender === coach.gender);
  const avatarInfo = AVATAR_MAP[coach.gender];

  if (!authChecked) {
    return (
      <div className="lp-boot">
        <KiliLogo size={28} />
      </div>
    );
  }

  if (!auth.authenticated) {
    return (
      <>
        <LandingPage
          daysLeft={trialInfo.daysLeft}
          dailyLimit={trialInfo.dailyLimit}
          trialActive={trialInfo.active}
          onSignIn={() => setLoginOpen(true)}
        />
        {loginOpen && (
          <LoginModal
            auth={auth}
            onClose={() => setLoginOpen(false)}
            onSignedIn={refreshAuthAndDb}
          />
        )}
      </>
    );
  }

  const hasOwnSarvam = Boolean(getSessionApiKey());

  return (
    <div className="app-frame">
      <div className="ambient-glow" aria-hidden="true" />

      {/* zero.university-style crisp black live status bar */}
      <div className="zbar">
        <div className="zbar-items">
          <span className={`zbar-dot ${serverReady ? 'is-live' : ''}`} />
          <span>SARVAM {hasOwnSarvam ? 'BYOK UNLIMITED' : trialInfo.active ? `FREE · ${trialInfo.daysLeft}D LEFT` : 'BYOK REQUIRED'}</span>
          {!hasOwnSarvam && quota && trialInfo.active && (
            <>
              <span className="zbar-sep">/</span>
              <span>{quota.remaining}/{quota.dailyLimit} CHECKS LEFT TODAY</span>
            </>
          )}
          <span className="zbar-sep">/</span>
          <span>SIMLI BYOK</span>
          <span className="zbar-sep">/</span>
          <span>{desktopAvailable ? 'WIN32 READY' : 'UPSTASH DB'}</span>
        </div>
        <span className="zbar-hint">PRESS ESC ANYTIME TO HALT</span>
      </div>

      {/* Architectural White Header */}
      <header className="topbar">
        <div className="brand">
          <KiliLogo size={24} />
          <span className="brand-name">kili</span>
          <CompanySwitcher
            companies={companies}
            activeId={activeCompanyId}
            onSelect={(c) => {
              setActiveCompanyId(c.id);
              setActiveCompanyIdState(c.id);
              setBusinessProfile((prev) => ({ ...prev, name: c.name, industry: c.industry || prev.industry }));
              void refreshDb();
            }}
            onListChange={(list, nextId) => {
              setCompanies(list);
              if (nextId) {
                const target = list.find((c) => c.id === nextId) || list[0];
                setActiveCompanyId(target.id);
                setActiveCompanyIdState(target.id);
                setBusinessProfile((prev) => ({ ...prev, name: target.name, industry: target.industry || prev.industry }));
                void refreshDb();
              }
            }}
          />
        </div>

        <nav className="nav-tabs" aria-label="Workspace views">
          {([
            { id: 'pulse', label: 'Pulse' },
            { id: 'records', label: 'Records' },
            { id: 'business', label: 'Invoices' },
            { id: 'companion', label: 'Assistant' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`nav-tab ${activeTab === tab.id ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
              {tab.id === 'business' && desktopRunning && <span className="tab-live-dot" />}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <div className="status-group" title="Live services status">
            <span className={`svc-pill ${serverReady ? 'is-ok' : ''}`}>Sarvam</span>
            <span className={`svc-pill ${simli.isLive ? 'is-ok' : simliServerReady ? 'is-ready' : ''}`}>
              {simli.isLive ? 'Lip-Sync' : 'Simli'}
            </span>
          </div>

          {installPrompt && (
            <button
              type="button"
              className="svc-pill is-ok"
              onClick={() => {
                void installPrompt.prompt().then(() => setInstallPrompt(null));
              }}
              title="Install kili as a standalone app (zero SmartScreen warnings)"
            >
              Install App
            </button>
          )}

          <button
            type="button"
            className={`svc-pill ${strictSafety ? 'is-ready' : ''}`}
            onClick={() => setAuditOpen(true)}
            title="View Safety Net audit log & safety controls"
          >
            Safety
          </button>

          <span className="xp-badge">LVL {level} · {stats.xp} XP</span>

          <button
            type="button"
            className={`svc-pill ${auth.authenticated ? 'is-ok' : ''}`}
            onClick={() => setLoginOpen(true)}
            title={auth.authenticated && auth.user ? `Signed in as ${auth.user.email}` : 'Sign in with Google or Email'}
          >
            {auth.authenticated && auth.user ? auth.user.name.split(' ')[0] : 'Sign in'}
          </button>

          {desktopRunning && (
            <button type="button" className="stop-pill" onClick={() => void emergencyStop()}>
              Esc Stop
            </button>
          )}

          <select
            className="lang-select"
            value={language}
            aria-label="Select voice and response language"
            onChange={(e) => {
              unlockVoiceAudio();
              setLanguage(e.target.value as LanguageCode);
            }}
          >
            <optgroup label="Indian Languages (Sarvam Native)">
              {SUPPORTED_LANGUAGES.filter((l) => l.group === 'Indian').map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native} · {l.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="World Languages">
              {SUPPORTED_LANGUAGES.filter((l) => l.group === 'World').map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native} · {l.label}
                </option>
              ))}
            </optgroup>
          </select>

          <button
            type="button"
            className={`nav-icon ${screenActive ? 'is-accent' : ''}`}
            onClick={() => void toggleScreenGlance()}
            title="Attach live screen snapshot to messages"
            aria-label="Toggle screen glance"
          >
            <EyeIcon />
          </button>

          <button
            type="button"
            className={`nav-icon ${muted ? 'is-muted' : ''}`}
            onClick={() => {
              unlockVoiceAudio();
              setMuted((m) => !m);
            }}
            title={muted ? 'Unmute voice' : 'Mute voice'}
            aria-label="Toggle mute"
          >
            {muted ? <VolumeOffIcon /> : <VolumeOnIcon />}
          </button>

          <button
            type="button"
            className="nav-icon"
            onClick={() => {
              unlockVoiceAudio();
              setSettingsOpen(true);
            }}
            title="Companion Studio & Simli settings"
            aria-label="Open Studio"
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="main-stage">
        {activeTab === 'pulse' && (
          <PulseView
            db={db}
            onRefreshDb={refreshDb}
            profile={businessProfile}
            language={language}
            coachName={coach.name}
            coachGender={coach.gender}
            visualMode={coach.visualMode}
            mood={mood}
            speaking={speaking}
            listening={liveState === 'listening' || liveState === 'paused_tts'}
            hearing={liveState === 'hearing'}
            micLevel={micLevel}
            screenActive={screenActive}
            videoStream={simli.mediaStream}
            lipSyncState={simli.status}
            simliIsLive={simli.isLive}
            simliStatus={simli.status}
            simliError={simli.error}
            liveMicEnabled={liveMicEnabled}
            pipOpen={Boolean(pipWindow && !pipWindow.closed)}
            caption={caption}
            onSpeak={(text) => void speak(text)}
            onToggleLipSync={handleLipSyncClick}
            onTogglePopOut={() => void togglePopOutPiP()}
            onToggleMic={() => {
              unlockVoiceAudio();
              setLiveMicEnabled((v) => !v);
            }}
            onSwapGender={() => handleSwapGender()}
            onToggleVisualMode={toggleVisualMode}
            onAwardXp={awardXp}
            onGoTab={(t) => setActiveTab(t)}
          />
        )}

        {activeTab === 'records' && (
          <RecordsView
            db={db}
            onRefresh={refreshDb}
            onGoPulse={() => setActiveTab('pulse')}
          />
        )}

        {activeTab === 'business' && (
          <BusinessDeskView
            profile={businessProfile}
            onUpdateProfile={setBusinessProfile}
            language={language}
            coachName={coach.name}
            coachGender={coach.gender}
            visualMode={coach.visualMode}
            mood={mood}
            speaking={speaking}
            listening={liveState === 'listening' || liveState === 'paused_tts'}
            hearing={liveState === 'hearing'}
            micLevel={micLevel}
            screenActive={screenActive}
            videoStream={simli.mediaStream}
            lipSyncState={simli.status}
            simliIsLive={simli.isLive}
            simliStatus={simli.status}
            simliError={simli.error}
            liveMicEnabled={liveMicEnabled}
            pipOpen={Boolean(pipWindow && !pipWindow.closed)}
            caption={caption}
            onSpeak={(text) => void speak(text)}
            onToggleLipSync={handleLipSyncClick}
            onTogglePopOut={() => void togglePopOutPiP()}
            onToggleMic={() => {
              unlockVoiceAudio();
              setLiveMicEnabled((v) => !v);
            }}
            onSwapGender={() => handleSwapGender()}
            onToggleVisualMode={toggleVisualMode}
            onAwardXp={awardXp}
            onOpenFollowUp={(followPrompt) => {
              setActiveTab('companion');
              void sendPrompt(followPrompt);
            }}
          />
        )}

        {activeTab === 'companion' && (
          <div className="companion-grid">
            {/* Left Stage — Talking Simli Avatar + Capsule Controls */}
            <section className="avatar-col">
              <JarvisAvatar
                name={coach.name}
                gender={coach.gender}
                visualMode={coach.visualMode}
                mood={mood}
                speaking={speaking}
                listening={liveState === 'listening' || liveState === 'paused_tts'}
                hearing={liveState === 'hearing'}
                thinking={thinking || liveState === 'thinking'}
                micLevel={micLevel}
                screenActive={screenActive}
                videoStream={simli.mediaStream}
                lipSyncState={simli.status}
                onQuickSwapGender={() => handleSwapGender()}
                onToggleVisualMode={toggleVisualMode}
              />

              <div className="caption-bar">
                <p>{liveState === 'hearing' ? 'Listening…' : caption}</p>
                {audioSource === 'bulbul' && !muted && (
                  <span className="caption-meta">
                    {simli.isLive ? `Simli WebRTC · ${coach.speaker}` : `Bulbul v3 · ${coach.speaker}`}
                  </span>
                )}
              </div>

              <button
                type="button"
                className={`btn-lipsync-sleek ${simli.isLive ? 'is-live' : ''}`}
                onClick={handleLipSyncClick}
              >
                <SparkIcon />
                <span>
                  {simli.isLive
                    ? 'Live Lip-Sync Active · Stop'
                    : simli.status === 'connecting'
                      ? 'Connecting Simli WebRTC…'
                      : 'Start Hyperreal Lip-Sync (Simli)'}
                </span>
              </button>

              <div className="avatar-actions-pair">
                <button type="button" className="btn-secondary" onClick={() => void togglePopOutPiP()}>
                  <PopOutIcon />
                  <span>{pipWindow && !pipWindow.closed ? 'Close Capsule' : 'Pop Out'}</span>
                </button>
                <button
                  type="button"
                  className={`btn-secondary ${liveMicEnabled ? 'is-live' : ''}`}
                  onClick={() => {
                    unlockVoiceAudio();
                    setLiveMicEnabled((v) => !v);
                  }}
                >
                  <MicIcon />
                  <span>{liveMicEnabled ? 'Mic Live' : 'Talk Live'}</span>
                </button>
              </div>
              <button
                type="button"
                className={`btn-secondary btn-cam-row ${cam.enabled ? 'is-live' : ''}`}
                onClick={() => void cam.toggle()}
              >
                <EyeIcon />
                <span>
                  {cam.enabled
                    ? `Cam ON · ${cam.presence === 'away' ? 'Away' : 'With You'} (0-tok idle)`
                    : 'See Me (Optional Cam · Token-Efficient)'}
                </span>
              </button>
              {cam.enabled && (
                <video
                  ref={cam.videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="self-cam-preview"
                  aria-label="Your optional body-doubling camera preview"
                />
              )}
              {(simli.error || micError || cam.error) && <p className="micro-error">{simli.error || micError || cam.error}</p>}
            </section>

            {/* Right Column — Focus Anchor, Quick Actions, Conversational Stream */}
            <section className="desk-col">
              <div className="anchor-panel">
                <button
                  type="button"
                  className="ring-btn"
                  onClick={() => {
                    unlockVoiceAudio();
                    setTimerRunning((r) => !r);
                  }}
                  title={timerRunning ? 'Pause timer' : 'Start focus timer'}
                >
                  <svg viewBox="0 0 76 76" className="ring-svg">
                    <circle cx="38" cy="38" r={ringRadius} className="ring-track" />
                    <circle
                      cx="38"
                      cy="38"
                      r={ringRadius}
                      className={`ring-arc ${timerRunning ? 'is-running' : ''}`}
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <span className="ring-label">
                    <strong>{formatMMSS(remainingSec)}</strong>
                    <small>{timerRunning ? 'PAUSE' : 'START'}</small>
                  </span>
                </button>

                <div className="anchor-content">
                  <div className="anchor-top">
                    <span className="section-label">FOCUS ANCHOR</span>
                    <div className="preset-pills">
                      {TIMER_PRESETS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`preset-btn ${timerPresetMin === m ? 'is-active' : ''}`}
                          onClick={() => {
                            setTimerPresetMin(m);
                            setRemainingSec(m * 60);
                            setTimerRunning(false);
                          }}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
                  </div>

                  {editingAnchor ? (
                    <form
                      className="anchor-edit"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (anchorDraft.trim()) setActiveAnchor(anchorDraft.trim());
                        setEditingAnchor(false);
                      }}
                    >
                      <input
                        className="field-input"
                        value={anchorDraft}
                        onChange={(e) => setAnchorDraft(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="btn-primary-sm">Save</button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="anchor-title"
                      onClick={() => {
                        setAnchorDraft(activeAnchor);
                        setEditingAnchor(true);
                      }}
                    >
                      {activeAnchor}
                    </button>
                  )}

                  <div className="anchor-btns">
                    <button type="button" className="btn-emerald-sm" onClick={awardAnchorComplete}>
                      <CheckIcon /> Complete (+25 XP)
                    </button>
                    <button
                      type="button"
                      className={`btn-ghost-xs ${parkingLot.length ? 'is-warn' : ''}`}
                      onClick={() => setParkingOpen((o) => !o)}
                    >
                      Parking Lot ({parkingLot.length})
                    </button>
                  </div>
                </div>
              </div>

              {parkingOpen && (
                <div className="parking-panel">
                  <div className="rail-card-head">
                    <span className="section-label">SAFE TANGENT PARKING LOT · PRISM</span>
                    <button type="button" className="icon-tiny" onClick={() => setParkingOpen(false)} aria-label="Close">
                      <CloseIcon />
                    </button>
                  </div>
                  {parkingLot.length === 0 ? (
                    <p className="trace-empty">Say any random side-thought aloud — it lands here safely without breaking your focus.</p>
                  ) : (
                    <ul className="park-list">
                      {parkingLot.map((p) => (
                        <li key={p.id} className="park-row">
                          <span>{p.note}</span>
                          <div>
                            <button
                              type="button"
                              className="btn-ghost-xs"
                              onClick={() => {
                                setActiveAnchor(p.note);
                                setParkingLot((prev) => prev.filter((x) => x.id !== p.id));
                                playCheckpointChime(0, muted);
                              }}
                            >
                              Anchor
                            </button>
                            <button
                              type="button"
                              className="btn-ghost-xs"
                              onClick={() => setParkingLot((prev) => prev.filter((x) => x.id !== p.id))}
                            >
                              ×
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="quick-row">
                {QUICK_ACTIONS.map((qa) => (
                  <button
                    key={qa.label}
                    type="button"
                    className={`quick-chip ${qa.kind === 'desktop' ? 'is-sky' : ''}`}
                    disabled={thinking}
                    onClick={() => (qa.kind === 'desktop' ? runInDesktop(qa.prompt) : void sendPrompt(qa.prompt))}
                  >
                    {qa.label}
                  </button>
                ))}
              </div>

              <div className="stream-panel">
                <div className="stream-scroll">
                  {feed.map((item) => (
                    <article key={item.id} className={`chat-item chat-item--${item.role}`}>
                      <div className="chat-meta">
                        <span>{item.role === 'user' ? 'YOU' : coach.name.toUpperCase()}</span>
                        {item.model && <em className="meta-pill is-model">{item.model}</em>}
                        {typeof item.latencyMs === 'number' && (
                          <em className="meta-pill is-dim">{(item.latencyMs / 1000).toFixed(1)}s</em>
                        )}
                        {item.prism && (
                          <em className="meta-pill">
                            Prism · {item.prism.intent.replace('_', ' ')} {Math.round(item.prism.confidence * 100)}%
                          </em>
                        )}
                        {item.usedVision && <em className="meta-pill is-amber">gemma4 vision</em>}
                      </div>

                      {(item.thinking || (item.toolTrace && item.toolTrace.length > 0)) && (
                        <details className="think-drawer">
                          <summary>
                            Thought
                            {item.reasoningTokens ? ` · ${item.reasoningTokens} tok` : ''}
                            {item.toolTrace?.length ? ` · ${item.toolTrace.length} tool${item.toolTrace.length > 1 ? 's' : ''}` : ''}
                          </summary>
                          {item.toolTrace && item.toolTrace.length > 0 && (
                            <div className="tool-trace-list">
                              {item.toolTrace.map((tr, idx) => (
                                <div key={idx} className="tool-trace-row">
                                  <span className={`tool-badge ${tr.ok ? 'is-ok' : ''}`}>{tr.tool}</span>
                                  <span>{tr.summary}</span>
                                  {tr.results && tr.results.length > 0 && (
                                    <div className="tool-links">
                                      {tr.results.slice(0, 3).map((r, ri) => (
                                        <a key={ri} href={r.url} target="_blank" rel="noreferrer">
                                          {r.title || r.url} ↗
                                        </a>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {item.thinking && <p className="think-text">{item.thinking}</p>}
                        </details>
                      )}

                      {item.role === 'assistant' ? (
                        <RichAnswer text={item.answer || item.text} />
                      ) : (
                        <p className="chat-text">{item.text}</p>
                      )}

                      {item.pendingShellApproval && (
                        <div className="shell-approve-card">
                          <div className="approval-head">
                            <span className="approval-badge">APPROVE SHELL COMMAND</span>
                          </div>
                          <code className="shell-cmd">{item.pendingShellApproval.command}</code>
                          <div className="approval-actions">
                            <button
                              type="button"
                              className="btn-approve"
                              onClick={() => void handleShellApproval(item.id, item.pendingShellApproval!, true)}
                            >
                              <CheckIcon /> Approve &amp; Run
                            </button>
                            <button
                              type="button"
                              className="btn-skip"
                              onClick={() => void handleShellApproval(item.id, item.pendingShellApproval!, false)}
                            >
                              <CloseIcon /> Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {item.summary && (
                        <div className="action-bar">
                          <span>{item.summary}</span>
                          {(item.previewUrl || item.targetUrl) && (
                            <a href={item.previewUrl || item.targetUrl} target="_blank" rel="noreferrer">
                              Open ↗
                            </a>
                          )}
                        </div>
                      )}

                      {item.card && item.card.kind === 'skydive' && (
                        <div className="booking-card">
                          <div className="booking-head">
                            <div>
                              <span className="section-label">INDIA BOOKING BRIEF</span>
                              <h3>{item.card.title}</h3>
                            </div>
                            <a href={item.card.bookingUrl} target="_blank" rel="noreferrer" className="btn-primary-sm">
                              Book Slot
                            </a>
                          </div>
                          <p className="booking-price">{item.card.priceGuide}</p>
                          <div className="zone-row">
                            {item.card.dropZones.map((z) => <span key={z}>{z}</span>)}
                          </div>
                          <ul className="booking-list">
                            {item.card.checklist.map((c) => <li key={c}>{c}</li>)}
                          </ul>
                        </div>
                      )}
                    </article>
                  ))}
                  {thinking && (
                    <div className="chat-item chat-item--assistant is-pending">
                      <div className="chat-meta">
                        <span>{coach.name.toUpperCase()}</span>
                        <em className="meta-pill is-model">
                          {brainMode === 'deep' ? 'deepseekv4.1-flash' : brainMode === 'fast' ? '105b-conv' : 'auto reasoning'}
                        </em>
                      </div>
                      <p className="chat-text">Thinking deeply &amp; checking live tools…</p>
                    </div>
                  )}
                  <div ref={feedEndRef} />
                </div>

                <form
                  className="composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!input.trim()) return;
                    const msg = input;
                    setInput('');
                    void sendPrompt(msg);
                  }}
                >
                  <div className="brain-seg" role="group" aria-label="Reasoning depth">
                    {([
                      { id: 'auto', label: 'Auto' },
                      { id: 'deep', label: 'Deep' },
                      { id: 'fast', label: 'Fast' },
                    ] as const).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className={`brain-opt ${brainMode === b.id ? 'is-active' : ''}`}
                        onClick={() => setBrainMode(b.id)}
                        title={
                          b.id === 'deep'
                            ? 'Deep reasoning (deepseekv4.1-flash-1214 + multi-step live tools)'
                            : b.id === 'fast'
                              ? 'Fast banter (sarvam-105b-conversations)'
                              : 'Auto-routes between glm5.3-flash and deepseekv4.1-flash'
                        }
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  <input
                    className="composer-input"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={`Ask ${coach.name} anything complex — trade-offs, research, code review, or desktop control…`}
                  />
                  <button type="submit" className="composer-send" disabled={thinking || !input.trim()} aria-label="Send">
                    <ArrowRightIcon />
                  </button>
                </form>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'desktop' && (
          <DesktopAgentView
            name={coach.name}
            gender={coach.gender}
            mood={mood}
            speaking={speaking}
            listening={liveState === 'listening' || liveState === 'paused_tts'}
            hearing={liveState === 'hearing'}
            thinking={thinking}
            micLevel={micLevel}
            videoStream={simli.mediaStream}
            lipSyncState={simli.status}
            language={language}
            desktopAvailable={desktopAvailable}
            onSpeak={(text) => void speak(text)}
            onAwardXp={awardXp}
            onSavePlaybook={handleSavePlaybook}
            pendingGoal={pendingDesktopGoal}
            onConsumePendingGoal={() => setPendingDesktopGoal(null)}
            onRunningChange={setDesktopRunning}
          />
        )}

        {activeTab === 'workspace' && (
          <WorkspaceView
            playbooks={playbooks}
            onRunInDesktop={runInDesktop}
            onAwardXp={awardXp}
          />
        )}
      </main>

      {/* Studio Settings Modal */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Companion Studio" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <span className="section-label">COMPANION STUDIO</span>
                <h2>Customize {coach.name}</h2>
              </div>
              <button type="button" className="nav-icon" onClick={() => setSettingsOpen(false)} aria-label="Close">
                <CloseIcon />
              </button>
            </div>

            <div className="avatar-pick-grid">
              {(['female', 'male'] as CoachGender[]).map((g) => {
                const info = AVATAR_MAP[g];
                const active = coach.gender === g;
                return (
                  <button
                    key={g}
                    type="button"
                    className={`avatar-pick ${active ? 'is-selected' : ''}`}
                    onClick={() => handleSwapGender(g)}
                  >
                    <img src={info.src} alt={info.alt} />
                    <div>
                      <strong>{g === 'female' ? 'Her · Lina / Aanya' : 'Him · Mateo / Rohan'}</strong>
                      <span>{g === 'female' ? 'Warm co-pilot' : 'Sharp co-pilot'}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="chip-grid-2">
              <button
                type="button"
                className={`choice-chip ${coach.visualMode === 'avatar' ? 'is-selected' : ''}`}
                onClick={() => setCoach((p) => ({ ...p, visualMode: p.visualMode === 'avatar' ? 'halo' : 'avatar' }))}
              >
                <strong>Display: {coach.visualMode === 'avatar' ? 'Talking Avatar' : 'Aura / Halo Orb'}</strong>
                <small>{coach.visualMode === 'avatar' ? 'Circular portrait & Simli video' : 'Distraction-free pulsing halo'}</small>
              </button>
              <button
                type="button"
                className={`choice-chip ${coach.autoPopOut ? 'is-selected' : ''}`}
                onClick={() => setCoach((p) => ({ ...p, autoPopOut: !p.autoPopOut }))}
              >
                <strong>Auto Pop-Out: {coach.autoPopOut ? 'ON' : 'OFF'}</strong>
                <small>Floats beside apps on first click</small>
              </button>
            </div>

            <label className="field-stack">
              <span>Display Name</span>
              <input
                className="field-input"
                value={coach.name}
                maxLength={28}
                onChange={(e) => setCoach((p) => ({ ...p, name: e.target.value }))}
                placeholder={avatarInfo.defaultName}
              />
            </label>

            <div className="field-stack">
              <span>Bulbul v3 Voice</span>
              <div className="chip-grid-3">
                {filteredVoices.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`choice-chip ${coach.speaker === v.id ? 'is-selected' : ''}`}
                    onClick={() => setCoach((p) => ({ ...p, speaker: v.id }))}
                  >
                    <strong>{v.label}</strong>
                    <small>{v.vibe}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="field-stack">
              <span>Personality</span>
              <div className="chip-grid-2">
                {COACH_PERSONALITIES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`choice-chip ${coach.personality === p.id ? 'is-selected' : ''}`}
                    onClick={() => setCoach((prev) => ({ ...prev, personality: p.id }))}
                  >
                    <strong>{p.label}</strong>
                    <small>{p.desc}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="simli-panel" ref={simliBoxRef}>
              <div className="rail-card-head">
                <div>
                  <span className="section-label">REAL-TIME LIP-SYNC · SIMLI WEBRTC</span>
                  <strong className="simli-title">Lina &amp; Mateo presets pre-loaded</strong>
                </div>
                <a href="https://app.simli.com" target="_blank" rel="noreferrer" className="btn-ghost-xs">
                  Get Key ↗
                </a>
              </div>
              <label className="field-stack">
                <span>Simli API Key (100% BYOK · 50 min/mo free)</span>
                <input
                  type="password"
                  className="field-input"
                  value={simliKeyDraft}
                  onChange={(e) => {
                    setSimliKeyDraft(e.target.value);
                    setSessionSimliKey(e.target.value);
                  }}
                  placeholder="Paste your own Simli API key…"
                />
              </label>
              <div className="chip-grid-2">
                <label className="field-stack">
                  <span>Female Face ID (Lina)</span>
                  <input
                    className="field-input"
                    value={simliSettings.faceIdFemale}
                    onChange={(e) => setSimliSettings((s) => ({ ...s, faceIdFemale: e.target.value }))}
                    placeholder={simliDefaults.female || '8b1a04c8-b548-452f-bf7f-04907ea9720f'}
                  />
                </label>
                <label className="field-stack">
                  <span>Male Face ID (Mateo)</span>
                  <input
                    className="field-input"
                    value={simliSettings.faceIdMale}
                    onChange={(e) => setSimliSettings((s) => ({ ...s, faceIdMale: e.target.value }))}
                    placeholder={simliDefaults.male || '99767950-9d68-4783-a305-9118006d3363'}
                  />
                </label>
              </div>
              <button type="button" className={`btn-lipsync-sleek ${simli.isLive ? 'is-live' : ''}`} onClick={() => (simli.isLive ? void simli.stop() : void simli.connect())}>
                <SparkIcon />
                <span>{simli.isLive ? 'Disconnect Live Lip-Sync' : simli.status === 'connecting' ? 'Connecting…' : 'Connect Live Lip-Sync'}</span>
              </button>
              {simli.error && <p className="micro-error">{simli.error}</p>}
            </div>

            <details className="fold">
              <summary>Override Sarvam API key for this browser tab</summary>
              <div className="fold-row">
                <input
                  type="password"
                  className="field-input"
                  value={byokDraft}
                  onChange={(e) => setByokDraft(e.target.value)}
                  placeholder="sk_…"
                />
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    setSessionApiKey(byokDraft);
                    void fetchServerStatus().then((st) => setServerReady(Boolean(st.ok && st.sarvamConfigured)));
                  }}
                >
                  Apply
                </button>
              </div>
            </details>

            <div className="modal-foot">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  unlockVoiceAudio();
                  void speak(getVoicePreviewLine(coach, language), coach.speaker);
                }}
              >
                <VolumeOnIcon /> Preview Voice
              </button>
              <button type="button" className="btn-primary-sm" onClick={() => setSettingsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safety Net Audit Log Modal */}
      {auditOpen && (
        <div className="modal-backdrop" onClick={() => setAuditOpen(false)}>
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Safety Net Audit Log" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <span className="section-label">SAFETY NET &amp; AUDIT LOG</span>
                <h2>Control &amp; Transparency</h2>
              </div>
              <button type="button" className="nav-icon" onClick={() => setAuditOpen(false)} aria-label="Close">
                <CloseIcon />
              </button>
            </div>

            <div className="chip-grid-2">
              <button
                type="button"
                className={`choice-chip ${strictSafety ? 'is-selected' : ''}`}
                onClick={() => setStrictSafety((v) => !v)}
              >
                <strong>Strict Ask: {strictSafety ? 'ON' : 'OFF'}</strong>
                <small>{strictSafety ? 'Confirms every shell command' : 'Auto-runs read-only; confirms writes'}</small>
              </button>
              <button
                type="button"
                className={`choice-chip ${autoScreen ? 'is-selected' : ''}`}
                onClick={() => setAutoScreen((v) => !v)}
              >
                <strong>Auto Screen Vision: {autoScreen ? 'ON' : 'OFF'}</strong>
                <small>{autoScreen ? 'Sees screen when you ask about it' : 'Only when you toggle Eye'}</small>
              </button>
            </div>

            <div className="rail-card-head">
              <span className="section-label">RECENT ACTIONS ({auditLog.length})</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn-ghost-xs" onClick={() => void refreshAudit()}>Refresh</button>
                <button
                  type="button"
                  className="btn-ghost-xs"
                  onClick={() => {
                    setFeed([
                      {
                        id: 'welcome',
                        role: 'assistant',
                        text: `Fresh chat started — long-term preferences are still remembered.`,
                        action: 'none',
                        ts: Date.now(),
                      },
                    ]);
                  }}
                >
                  Clear Chat
                </button>
                <button type="button" className="btn-danger-sm" onClick={() => void triggerGlobalStop()}>Kill All</button>
              </div>
            </div>

            {auditLog.length === 0 ? (
              <p className="trace-empty">Every shell command, approval, block, and execution is logged here with timing.</p>
            ) : (
              <ul className="trace-list" style={{ maxHeight: 280 }}>
                {auditLog.map((entry) => (
                  <li key={entry.id} className="trace-item">
                    <div className="trace-item-top">
                      <strong>{entry.tool} · {entry.risk.toUpperCase()}</strong>
                      <span className="trace-meta">{entry.durationMs}ms · {new Date(entry.ts).toLocaleTimeString()}</span>
                    </div>
                    <p className="trace-thought" style={{ wordBreak: 'break-word' }}>{entry.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* First-Run BYOK Setup Wizard (auto-opens only if no .env or saved key exists) */}
      {byokWizardOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Connect Your API Keys">
            <div className="modal-head">
              <div>
                <span className="section-label">BRING YOUR OWN KEY · LOCAL FIRST</span>
                <h2>Connect kili in 30 seconds</h2>
              </div>
              <button type="button" className="nav-icon" onClick={() => setByokWizardOpen(false)} aria-label="Skip setup">
                <CloseIcon />
              </button>
            </div>
            <p className="ws-sub">
              Keys stay stored only in your browser/machine. Nothing is sent anywhere except directly to Sarvam &amp; Simli.
            </p>
            <label className="field-stack">
              <span>Sarvam AI API Key (required · dashboard.sarvam.ai)</span>
              <input
                type="password"
                className="field-input"
                value={byokDraft}
                onChange={(e) => setByokDraft(e.target.value)}
                placeholder="sk_…"
              />
            </label>
            <label className="field-stack">
              <span>Simli API Key (optional · 50 free min/mo · app.simli.com)</span>
              <input
                type="password"
                className="field-input"
                value={simliKeyDraft}
                onChange={(e) => setSimliKeyDraft(e.target.value)}
                placeholder="Optional — unlocks real-time lip-sync video"
              />
            </label>
            <div className="modal-foot">
              <button type="button" className="btn-secondary" onClick={() => setByokWizardOpen(false)}>
                Explore First
              </button>
              <button
                type="button"
                className="btn-primary-sm"
                onClick={() => {
                  setSessionApiKey(byokDraft);
                  setSessionSimliKey(simliKeyDraft);
                  void fetchServerStatus().then((st) => setServerReady(Boolean(st.ok && st.sarvamConfigured)));
                  setByokWizardOpen(false);
                }}
              >
                Save &amp; Start
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Tap Google / Email Login Modal */}
      {loginOpen && (
        <LoginModal
          auth={auth}
          onClose={() => setLoginOpen(false)}
          onSignedIn={refreshAuthAndDb}
        />
      )}

      {/* Always-on-top Floating Capsule (Document Picture-in-Picture) */}
      {pipWindow && !pipWindow.closed && (
        <FloatingCompanion
          pipWindow={pipWindow}
          name={coach.name}
          gender={coach.gender}
          visualMode={coach.visualMode}
          mood={mood}
          activeAnchor={activeAnchor}
          timerText={formatMMSS(remainingSec)}
          caption={caption}
          speaking={speaking}
          listening={liveState === 'listening' || liveState === 'paused_tts'}
          hearing={liveState === 'hearing'}
          thinking={thinking || liveState === 'thinking'}
          micLevel={micLevel}
          muted={muted}
          screenActive={screenActive}
          videoStream={simli.mediaStream}
          lipSyncState={simli.status}
          onToggleVisualMode={toggleVisualMode}
          onCompleteAnchor={awardAnchorComplete}
          onToggleMute={() => { unlockVoiceAudio(); setMuted((m) => !m); }}
          onToggleMic={() => { unlockVoiceAudio(); setLiveMicEnabled((v) => !v); }}
          onSendCommand={(txt) => void sendPrompt(txt)}
          onClose={() => setPipWindow(null)}
        />
      )}
    </div>
  );
}
