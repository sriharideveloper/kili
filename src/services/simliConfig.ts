import type { CoachGender } from '../data/coachProfiles';

export interface SimliSettings {
  faceIdFemale: string;
  faceIdMale: string;
}

const SIMLI_KEY_STORAGE = 'kili_simli_key_session';
const SIMLI_FACES_STORAGE = 'kili_simli_faces_v1';

export function getSessionSimliKey(): string {
  try {
    return sessionStorage.getItem(SIMLI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setSessionSimliKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) sessionStorage.setItem(SIMLI_KEY_STORAGE, trimmed);
    else sessionStorage.removeItem(SIMLI_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function loadSimliSettings(): SimliSettings {
  try {
    const raw = localStorage.getItem(SIMLI_FACES_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SimliSettings>;
      return {
        faceIdFemale: typeof parsed.faceIdFemale === 'string' ? parsed.faceIdFemale.trim() : '',
        faceIdMale: typeof parsed.faceIdMale === 'string' ? parsed.faceIdMale.trim() : '',
      };
    }
  } catch {
    // ignore
  }
  return { faceIdFemale: '', faceIdMale: '' };
}

export function saveSimliSettings(settings: SimliSettings): void {
  try {
    localStorage.setItem(SIMLI_FACES_STORAGE, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getFaceIdForGender(settings: SimliSettings, gender: CoachGender): string {
  return (gender === 'male' ? settings.faceIdMale : settings.faceIdFemale).trim();
}
