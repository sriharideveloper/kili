import type { NormalizedLandmark } from '../types';
import { LM } from './poseMath';

export type DeskPresence = 'focused' | 'looking_away' | 'absent';

/**
 * Close-range (2 ft laptop/phone distance!) desk presence check using ONLY
 * nose & shoulder landmarks — zero ankles or standing back ever required.
 */
export function evaluateDeskPresence(landmarks: NormalizedLandmark[] | null): DeskPresence {
  if (!landmarks || landmarks.length < 13) return 'absent';

  const nose = landmarks[LM.NOSE];
  const ls = landmarks[LM.LEFT_SHOULDER];
  const rs = landmarks[LM.RIGHT_SHOULDER];

  const noseVis = nose?.visibility ?? 0;
  const shoulderVis = Math.max(ls?.visibility ?? 0, rs?.visibility ?? 0);

  if (noseVis < 0.35 && shoulderVis < 0.35) return 'absent';

  // If nose drops way below frame or drifts far to the side, user is likely looking at phone / away
  if (nose.y > 0.86 || nose.x < 0.08 || nose.x > 0.92) {
    return 'looking_away';
  }

  return 'focused';
}
