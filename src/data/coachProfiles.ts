import type { LanguageCode } from '../types';

export type CoachGender = 'female' | 'male';
export type CoachPersonality = 'warm' | 'hype' | 'calm' | 'sharp';
export type AvatarVisualMode = 'avatar' | 'halo';

export interface CoachVoiceOption {
  id: string;
  label: string;
  vibe: string;
  gender: CoachGender;
}

export interface CoachProfile {
  name: string;
  gender: CoachGender;
  speaker: string;
  personality: CoachPersonality;
  visualMode: AvatarVisualMode;
  autoPopOut: boolean;
}

export const SUPPORTED_LANGUAGES: Array<{
  code: LanguageCode;
  label: string;
  native: string;
  group: 'Indian' | 'World';
  sarvamNativeTts: boolean;
}> = [
  // 11 Indian languages (native Sarvam Bulbul v3 + Saaras v4)
  { code: 'en-IN', label: 'English (India)', native: 'EN', group: 'Indian', sarvamNativeTts: true },
  { code: 'hi-IN', label: 'Hindi', native: 'हिन्दी', group: 'Indian', sarvamNativeTts: true },
  { code: 'ml-IN', label: 'Malayalam', native: 'മലയാളം', group: 'Indian', sarvamNativeTts: true },
  { code: 'ta-IN', label: 'Tamil', native: 'தமிழ்', group: 'Indian', sarvamNativeTts: true },
  { code: 'te-IN', label: 'Telugu', native: 'తెలుగు', group: 'Indian', sarvamNativeTts: true },
  { code: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ', group: 'Indian', sarvamNativeTts: true },
  { code: 'bn-IN', label: 'Bengali', native: 'বাংলা', group: 'Indian', sarvamNativeTts: true },
  { code: 'mr-IN', label: 'Marathi', native: 'मराठी', group: 'Indian', sarvamNativeTts: true },
  { code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી', group: 'Indian', sarvamNativeTts: true },
  { code: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ', group: 'Indian', sarvamNativeTts: true },
  { code: 'od-IN', label: 'Odia', native: 'ଓଡ଼ିଆ', group: 'Indian', sarvamNativeTts: true },
  // 8 World languages (LLM + multilingual voice playback)
  { code: 'en-US', label: 'English (Global)', native: 'EN-US', group: 'World', sarvamNativeTts: false },
  { code: 'es-ES', label: 'Spanish', native: 'Español', group: 'World', sarvamNativeTts: false },
  { code: 'fr-FR', label: 'French', native: 'Français', group: 'World', sarvamNativeTts: false },
  { code: 'de-DE', label: 'German', native: 'Deutsch', group: 'World', sarvamNativeTts: false },
  { code: 'ja-JP', label: 'Japanese', native: '日本語', group: 'World', sarvamNativeTts: false },
  { code: 'ko-KR', label: 'Korean', native: '한국어', group: 'World', sarvamNativeTts: false },
  { code: 'pt-BR', label: 'Portuguese', native: 'Português', group: 'World', sarvamNativeTts: false },
  { code: 'ar-SA', label: 'Arabic', native: 'العربية', group: 'World', sarvamNativeTts: false },
];

export const AVATAR_MAP: Record<CoachGender, { defaultName: string; src: string; alt: string; tagline: string }> = {
  female: {
    defaultName: 'Lina',
    src: '/assets/avatar-aanya.jpg',
    alt: 'Lina — talking AI companion',
    tagline: 'Your floating body-doubling AI co-pilot',
  },
  male: {
    defaultName: 'Mateo',
    src: '/assets/avatar-rohan.jpg',
    alt: 'Mateo — talking AI companion',
    tagline: 'Your floating body-doubling AI co-pilot',
  },
};

/**
 * Sleek, youthful verified Bulbul v3 speakers prioritized first.
 */
export const COACH_VOICES: CoachVoiceOption[] = [
  // Female — youthful, crisp, modern
  { id: 'ritu', label: 'Ritu', vibe: 'Bright & youthful', gender: 'female' },
  { id: 'ishita', label: 'Ishita', vibe: 'Sleek & lively', gender: 'female' },
  { id: 'suhani', label: 'Suhani', vibe: 'Fresh & upbeat', gender: 'female' },
  { id: 'tanya', label: 'Tanya', vibe: 'Cool & modern', gender: 'female' },
  { id: 'shreya', label: 'Shreya', vibe: 'Sharp & crisp', gender: 'female' },
  { id: 'priya', label: 'Priya', vibe: 'Warm & clear', gender: 'female' },
  { id: 'simran', label: 'Simran', vibe: 'Playful & natural', gender: 'female' },
  { id: 'kavya', label: 'Kavya', vibe: 'Calm & soft', gender: 'female' },
  // Male — youthful, sleek, modern
  { id: 'aditya', label: 'Aditya', vibe: 'Crisp & youthful', gender: 'male' },
  { id: 'varun', label: 'Varun', vibe: 'Fresh & agile', gender: 'male' },
  { id: 'rehan', label: 'Rehan', vibe: 'Sleek & smooth', gender: 'male' },
  { id: 'soham', label: 'Soham', vibe: 'Clean & modern', gender: 'male' },
  { id: 'manan', label: 'Manan', vibe: 'Upbeat & friendly', gender: 'male' },
  { id: 'aayan', label: 'Aayan', vibe: 'Light & expressive', gender: 'male' },
  { id: 'rohan', label: 'Rohan', vibe: 'Confident & clear', gender: 'male' },
  { id: 'shubh', label: 'Shubh', vibe: 'Warm & grounded', gender: 'male' },
];

export const COACH_PERSONALITIES: Array<{
  id: CoachPersonality;
  label: string;
  desc: string;
}> = [
  { id: 'warm', label: 'Warm Buddy', desc: 'Zero guilt, gentle momentum' },
  { id: 'hype', label: 'Hype Partner', desc: 'Youthful, witty, energetic' },
  { id: 'calm', label: 'Calm Anchor', desc: 'Quiet focus & steady breath' },
  { id: 'sharp', label: 'Sharp Jarvis', desc: 'Concise strategist, acts fast' },
];

export const DEFAULT_COACH_PROFILE: CoachProfile = {
  name: 'Lina',
  gender: 'female',
  speaker: 'ritu',
  personality: 'warm',
  visualMode: 'avatar',
  autoPopOut: true,
};

const STORAGE_KEY = 'kili_jarvis_profile_v3';

export function getAvatarForGender(gender: CoachGender) {
  return AVATAR_MAP[gender] || AVATAR_MAP.female;
}

export function isSarvamTtsLanguage(code: LanguageCode): boolean {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code)?.sarvamNativeTts ?? false;
}

export function loadCoachProfile(): CoachProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CoachProfile>;
      const gender: CoachGender = parsed.gender === 'male' ? 'male' : 'female';
      const validVoice = COACH_VOICES.some((v) => v.id === parsed.speaker);
      const validPersonality = COACH_PERSONALITIES.find((p) => p.id === parsed.personality)?.id || 'warm';
      const visualMode: AvatarVisualMode = parsed.visualMode === 'halo' ? 'halo' : 'avatar';
      const cleanName =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 28)
          : AVATAR_MAP[gender].defaultName;
      return {
        name: cleanName,
        gender,
        speaker: validVoice ? parsed.speaker! : gender === 'female' ? 'ritu' : 'aditya',
        personality: validPersonality,
        visualMode,
        autoPopOut: parsed.autoPopOut !== false,
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_COACH_PROFILE };
}

export function saveCoachProfile(profile: CoachProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function getVoicePreviewLine(profile: CoachProfile, language: LanguageCode): string {
  const n = profile.name.trim() || AVATAR_MAP[profile.gender].defaultName;
  switch (language) {
    case 'hi-IN':
      return `हे! मैं ${n} हूँ — चलो आज आराम से फोकस करते हैं और सारा काम निपटाते हैं।`;
    case 'ml-IN':
      return `ഹേയ്! ഞാൻ ${n}. നമുക്ക് ഇന്ന് കൂളായി ഫോക്കസ് ചെയ്ത് എല്ലാം ചെയ്തുതീർക്കാം.`;
    case 'ta-IN':
      return `ஹேய்! நான் ${n}. இன்னைக்கு கூலா ஃபோக்கஸ் பண்ணி எல்லாம் முடிச்சிடலாம்.`;
    case 'te-IN':
      return `హేయ్! నేను ${n}. ఈరోజు సింపుల్‌గా ఫోకస్ చేసి పనులన్నీ పూర్తి చేద్దాం.`;
    case 'kn-IN':
      return `ಹೇಯ್! ನಾನು ${n}. ಇವತ್ತು ಕೂಲ್ ಆಗಿ ಫೋಕಸ್ ಮಾಡಿ ಎಲ್ಲ ಮುಗಿಸೋಣ.`;
    case 'bn-IN':
      return `হেই! আমি ${n}। চলো আজ ফোকাস করে সব কাজ শেষ করি।`;
    case 'mr-IN':
      return `हे! मी ${n} आहे. चला आज मस्त फोकस करून कामं उरकून घेऊया.`;
    case 'gu-IN':
      return `હેય! હું ${n} છું. ચાલો આજે શાંતિથી ફોકસ કરીએ.`;
    case 'pa-IN':
      return `ਹੇ! ਮੈਂ ${n} ਹਾਂ। ਚੱਲ ਅੱਜ ਵਧੀਆ ਫੋਕਸ ਨਾਲ ਕੰਮ ਨਿਬੇੜਦੇ ਹਾਂ।`;
    case 'od-IN':
      return `ହେ! ମୁଁ ${n}। ଆସ ଆଜି ଫୋକସ୍ କରି ସବୁ କାମ ସାରିବା।`;
    case 'es-ES':
      return `¡Hola! Soy ${n}. Estoy aquí contigo para ayudarte a enfocarte y ejecutar rápido.`;
    case 'fr-FR':
      return `Salut ! Je suis ${n}. On se concentre ensemble et j'exécute le reste.`;
    case 'de-DE':
      return `Hey! Ich bin ${n}. Lass uns fokussiert bleiben und deine Aufgaben erledigen.`;
    case 'ja-JP':
      return `やあ！${n}だよ。一緒に集中して、タスクをサクッと片付けよう。`;
    case 'ko-KR':
      return `안녕! 나는 ${n}야. 같이 집중해서 할 일을 빠르게 끝내자.`;
    case 'pt-BR':
      return `Oi! Eu sou ${n}. Vamos focar juntos e resolver tudo rapidinho.`;
    case 'ar-SA':
      return `مرحباً! أنا ${n}. دعنا نركز معاً وننجز مهامك بسرعة.`;
    default:
      if (profile.personality === 'sharp') return `Hey, I'm ${n}. Give me the goal — I'll think it through, check the facts, and execute.`;
      if (profile.personality === 'hype') return `Yo, I'm ${n}! Ready to crush one focused sprint and knock out your list?`;
      if (profile.personality === 'calm') return `Hi, I'm ${n}. Breathe easy. Just pick one tiny thing — I'll handle the rest beside you.`;
      return `Hey, I'm ${n} — right beside your screen. Body-doubling, quick actions, zero overwhelm.`;
  }
}
