export interface PilotProfile {
  xp: number;
  streak: number;
  dropsLanded: number;
  excusesDeflected: number;
  badges: string[];
  lastDropDate: string;
}

const STORAGE_KEY = 'kili_drop_pilot_v1';

const RANKS: Array<{ level: number; minXp: number; title: string }> = [
  { level: 1, minXp: 0, title: 'Cadet' },
  { level: 2, minXp: 250, title: 'Cloud Diver' },
  { level: 3, minXp: 600, title: 'Wind Runner' },
  { level: 4, minXp: 1100, title: 'Stratosphere Ace' },
  { level: 5, minXp: 1800, title: 'Anti-Inertia Pilot' },
  { level: 6, minXp: 2700, title: 'Time Bender' },
  { level: 7, minXp: 4000, title: 'Zero-Stall Legend' },
];

export const BADGE_META: Record<string, { label: string; desc: string }> = {
  first_drop: { label: 'First Drop', desc: 'Landed your first mission' },
  high_alt: { label: 'High Altitude', desc: 'Landed with 5,000+ ft left' },
  no_excuse: { label: 'Excuse Shield', desc: 'Caught a Prism excuse and still landed' },
  speed_combo: { label: 'Combo x2', desc: 'Cleared checkpoints fast in a streak' },
  desk_locked: { label: 'Desk Locked', desc: 'Finished with 2ft camera focus on' },
  streak_3: { label: '3-Drop Streak', desc: '3 successful missions banked' },
};

export function loadPilotProfile(): PilotProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PilotProfile>;
      return {
        xp: Number(parsed.xp) || 0,
        streak: Number(parsed.streak) || 0,
        dropsLanded: Number(parsed.dropsLanded) || 0,
        excusesDeflected: Number(parsed.excusesDeflected) || 0,
        badges: Array.isArray(parsed.badges) ? parsed.badges : [],
        lastDropDate: typeof parsed.lastDropDate === 'string' ? parsed.lastDropDate : '',
      };
    }
  } catch {
    // ignore
  }
  return {
    xp: 0,
    streak: 0,
    dropsLanded: 0,
    excusesDeflected: 0,
    badges: [],
    lastDropDate: '',
  };
}

export function savePilotProfile(profile: PilotProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function getRankInfo(xp: number): {
  level: number;
  title: string;
  currentMin: number;
  nextMin: number;
  progress: number;
} {
  let current = RANKS[0];
  let next = RANKS[1];
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i].minXp) {
      current = RANKS[i];
      next = RANKS[i + 1] || { level: current.level + 1, minXp: current.minXp + 1500, title: 'Mythic' };
    }
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const progress = Math.max(0, Math.min(1, (xp - current.minXp) / span));
  return {
    level: current.level,
    title: current.title,
    currentMin: current.minXp,
    nextMin: next.minXp,
    progress,
  };
}
