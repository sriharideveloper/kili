export type CoreLanguageCode = 'en-IN' | 'ml-IN' | 'hi-IN';

export type LanguageCode =
  // 11 Indian languages (native Sarvam Bulbul v3 + Saaras v4)
  | 'en-IN'
  | 'hi-IN'
  | 'ml-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'bn-IN'
  | 'mr-IN'
  | 'gu-IN'
  | 'pa-IN'
  | 'od-IN'
  // 8 World languages
  | 'en-US'
  | 'es-ES'
  | 'fr-FR'
  | 'de-DE'
  | 'ja-JP'
  | 'ko-KR'
  | 'pt-BR'
  | 'ar-SA';

export type ModuleId = 'kalaripayattu' | 'silambam' | 'gatka' | 'gym' | 'defence';

export type StanceId =
  // Kalaripayattu (Complete Ashta Vadivu — 8)
  | 'gaja'
  | 'ashwa'
  | 'simha'
  | 'kukkuda'
  | 'mayura'
  | 'sarpa'
  | 'marjara'
  | 'matsya'
  // Silambam (8 Nilais)
  | 'surya'
  | 'vettu'
  | 'kumbam'
  | 'mayil'
  | 'kili_nilai'
  | 'puli'
  | 'aamai'
  | 'naagam'
  // Gatka (8 Pentras & Guards)
  | 'aagey'
  | 'peechy'
  | 'chaunk'
  | 'veer'
  | 'sajja'
  | 'khabba'
  | 'dhaal'
  | 'chakkar'
  // Gym Form (8 Essential Lifts & Close-Range Drills)
  | 'squat'
  | 'rdl'
  | 'plank'
  | 'lunge'
  | 'sumo'
  | 'ohp'
  | 'lat_lunge'
  | 'w_raise'
  // Self-Defence — Women's Safety (8 Guards & Escapes)
  | 'fence'
  | 'shield'
  | 'knee_base'
  | 'escape_base'
  | 'wrist_break'
  | 'shove_stop'
  | 'pivot_step'
  | 'seated_guard';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface JointMetricDefinition {
  id: string;
  label: string;
  target: number;
  tolerance: number;
  unit: 'deg' | 'ratio';
  weight: number;
  /** Which landmark index is the vertex highlighted when off-target */
  anchorLandmark: 'frontKnee' | 'backKnee' | 'leftKnee' | 'rightKnee' | 'hip' | 'frontElbow' | 'backElbow' | 'shoulder';
  cues: Record<
    CoreLanguageCode,
    {
      low: string;
      high: string;
    }
  >;
}

export interface StanceDefinition {
  id: StanceId;
  moduleId: ModuleId;
  name: string;
  sanskrit: string;
  localized: Record<CoreLanguageCode, { title: string; subtitle: string; cueHint: string; praise: string }>;
  holdSeconds: number;
  metrics: JointMetricDefinition[];
}

export interface ComputedMetric {
  id: string;
  label: string;
  actual: number;
  target: number;
  tolerance: number;
  unit: 'deg' | 'ratio';
  diff: number;
  /** 0 (far off) -> 1 (spot on) */
  accuracy: number;
  anchorIndex: number;
  direction: 'low' | 'high' | 'ok';
  fallbackCue: Record<CoreLanguageCode, string>;
}

export interface FramingCheck {
  ready: boolean;
  progress: number; // 0 -> 1 over lock duration
  trackingMode: 'full' | 'upper_only' | 'none';
  issue: 'none' | 'missing_person' | 'dim_light' | 'clipped_top' | 'clipped_left' | 'clipped_right' | 'missing_legs' | 'too_close' | 'too_far';
  message: Record<CoreLanguageCode, string>;
  spokenGuidance: Record<CoreLanguageCode, string>;
  minVisibility: number;
  missingAnkles: boolean;
  tooClose: boolean;
  missingParts: string[];
}

export interface PoseEvaluation {
  stanceId: StanceId;
  score: number; // 0 -> 100
  metrics: ComputedMetric[];
  worstMetric: ComputedMetric | null;
  inTargetZone: boolean;
  frontSide: 'left' | 'right';
  trackingMode: 'full' | 'upper_only';
  viewAngle: 'front' | 'diagonal' | 'side';
  used3D: boolean;
}

export interface CoachMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface MartialModule {
  id: ModuleId;
  name: string;
  shortLabel: string;
  region: string;
  status: 'active' | 'soon';
  badgeLabel: string;
  indicTitle: Record<CoreLanguageCode, string>;
  summary: string;
  stanceCount: number;
}
