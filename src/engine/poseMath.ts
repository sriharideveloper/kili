import type {
  ComputedMetric,
  FramingCheck,
  NormalizedLandmark,
  PoseEvaluation,
  StanceDefinition,
} from '../types';

// MediaPipe Pose landmark indices
export const LM = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const SKELETON_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.LEFT_ANKLE, LM.LEFT_FOOT_INDEX],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
  [LM.RIGHT_ANKLE, LM.RIGHT_FOOT_INDEX],
];

export const KEY_JOINTS = [
  LM.LEFT_SHOULDER,
  LM.RIGHT_SHOULDER,
  LM.LEFT_ELBOW,
  LM.RIGHT_ELBOW,
  LM.LEFT_WRIST,
  LM.RIGHT_WRIST,
  LM.LEFT_HIP,
  LM.RIGHT_HIP,
  LM.LEFT_KNEE,
  LM.RIGHT_KNEE,
  LM.LEFT_ANKLE,
  LM.RIGHT_ANKLE,
];

const LOWER_METRIC_IDS = new Set([
  'front_knee',
  'back_leg',
  'back_knee',
  'stance_knee',
  'left_knee',
  'right_knee',
  'stance_width',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dist3D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Interior angle at point B formed by BA and BC in degrees [0, 180].
 * Uses aspect-weighted 2D coordinates (for screen-space overlays & demo mode).
 */
export function jointAngleDeg(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  c: NormalizedLandmark,
  aspect = 1,
): number {
  const bax = (a.x - b.x) * aspect;
  const bay = a.y - b.y;
  const bcx = (c.x - b.x) * aspect;
  const bcy = c.y - b.y;
  const magA = Math.hypot(bax, bay);
  const magC = Math.hypot(bcx, bcy);
  if (magA < 1e-5 || magC < 1e-5) return 0;
  const cos = clamp((bax * bcx + bay * bcy) / (magA * magC), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * True metric 3D interior angle using MediaPipe worldLandmarks (meters).
 * Completely invariant to camera distance, lens FOV, portrait/landscape, and diagonal angle!
 */
export function jointAngle3DDeg(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  c: NormalizedLandmark,
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const baz = a.z - b.z;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const bcz = c.z - b.z;
  const magA = Math.hypot(bax, bay, baz);
  const magC = Math.hypot(bcx, bcy, bcz);
  if (magA < 1e-5 || magC < 1e-5) return 0;
  const cos = clamp((bax * bcx + bay * bcy + baz * bcz) / (magA * magC), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

export function midpoint(a: NormalizedLandmark, b: NormalizedLandmark): NormalizedLandmark {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
  };
}

/**
 * Angle of spine (hip midpoint -> shoulder midpoint) from vertical in degrees.
 * Works identically in 2D image space or 3D metric world space.
 */
export function torsoTiltDeg(
  landmarks: NormalizedLandmark[],
  aspect = 1,
  use3D = false,
): number {
  const hipMid = midpoint(landmarks[LM.LEFT_HIP], landmarks[LM.RIGHT_HIP]);
  const shoulderMid = midpoint(landmarks[LM.LEFT_SHOULDER], landmarks[LM.RIGHT_SHOULDER]);
  if (use3D) {
    const horiz = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.z - hipMid.z);
    const vert = Math.max(Math.abs(hipMid.y - shoulderMid.y), 1e-5);
    return (Math.atan2(horiz, vert) * 180) / Math.PI;
  }
  const dx = (shoulderMid.x - hipMid.x) * aspect;
  const dy = hipMid.y - shoulderMid.y;
  if (Math.hypot(dx, dy) < 1e-5) return 0;
  return (Math.atan2(Math.abs(dx), Math.max(dy, 1e-5)) * 180) / Math.PI;
}

/**
 * Detects whether the camera is viewing the practitioner front-on, diagonally, or from the side.
 */
export function detectViewAngle(
  landmarks: NormalizedLandmark[],
  aspect = 1,
): 'front' | 'diagonal' | 'side' {
  const ls = landmarks[LM.LEFT_SHOULDER];
  const rs = landmarks[LM.RIGHT_SHOULDER];
  const lh = landmarks[LM.LEFT_HIP];
  const rh = landmarks[LM.RIGHT_HIP];
  const shoulderW = dist2D({ ...ls, x: ls.x * aspect }, { ...rs, x: rs.x * aspect });
  const shMid = midpoint(ls, rs);
  const hpMid = midpoint(lh, rh);
  const torsoH = Math.max(0.06, Math.abs(hpMid.y - shMid.y));
  const ratio = shoulderW / torsoH;
  if (ratio < 0.34) return 'side';
  if (ratio < 0.56) return 'diagonal';
  return 'front';
}

export class LandmarkSmoother {
  private prev: NormalizedLandmark[] | null = null;

  constructor(private readonly alpha = 0.34) {}

  smooth(next: NormalizedLandmark[]): NormalizedLandmark[] {
    if (!this.prev || this.prev.length !== next.length) {
      this.prev = next.map((p) => ({ ...p }));
      return this.prev;
    }
    const a = this.alpha;
    const inv = 1 - a;
    for (let i = 0; i < next.length; i++) {
      const p = this.prev[i];
      const n = next[i];
      p.x = p.x * inv + n.x * a;
      p.y = p.y * inv + n.y * a;
      p.z = p.z * inv + n.z * a;
      p.visibility = (p.visibility ?? 1) * inv + (n.visibility ?? 1) * a;
    }
    return this.prev;
  }

  reset(): void {
    this.prev = null;
  }
}

/**
 * Smart directional Framing Coach:
 * Tells the user EXACTLY which way to move/tilt/brighten when partially occluded,
 * AND unlocks graceful 'upper_only' tracking so close-range desk users still get scored!
 */
export function checkFullBodyFraming(
  landmarks: NormalizedLandmark[] | null,
  holdProgress: number,
  mirrored = true,
): FramingCheck {
  if (!landmarks || landmarks.length < 29) {
    return {
      ready: false,
      progress: 0,
      trackingMode: 'none',
      issue: 'missing_person',
      minVisibility: 0,
      missingAnkles: true,
      tooClose: false,
      missingParts: ['full body'],
      message: {
        'en-IN': 'Step into view — Kili is looking for you',
        'ml-IN': 'ക്യാമറയ്ക്ക് മുന്നിൽ വരൂ — കിളി നിങ്ങളെ തിരയുന്നു',
        'hi-IN': 'कैमरे के सामने आएं — किली आपको देख रही है',
      },
      spokenGuidance: {
        'en-IN': 'I cannot see you yet. Step in front of the camera facing the light.',
        'ml-IN': 'എനിക്ക് നിങ്ങളെ കാണാനാകുന്നില്ല. വെളിച്ചമുള്ളിടത്ത് ക്യാമറയ്ക്ക് മുന്നിൽ വരൂ.',
        'hi-IN': 'मैं आपको अभी नहीं देख पा रही हूँ। रोशनी में कैमरे के सामने आएं।',
      },
    };
  }

  const nose = landmarks[LM.NOSE];
  const ls = landmarks[LM.LEFT_SHOULDER];
  const rs = landmarks[LM.RIGHT_SHOULDER];
  const lw = landmarks[LM.LEFT_WRIST];
  const rw = landmarks[LM.RIGHT_WRIST];
  const lh = landmarks[LM.LEFT_HIP];
  const rh = landmarks[LM.RIGHT_HIP];
  const lk = landmarks[LM.LEFT_KNEE];
  const rk = landmarks[LM.RIGHT_KNEE];
  const la = landmarks[LM.LEFT_ANKLE];
  const ra = landmarks[LM.RIGHT_ANKLE];

  const upperVis = [nose, ls, rs].map((p) => p.visibility ?? 0);
  const avgUpperVis = upperVis.reduce((a, b) => a + b, 0) / upperVis.length;
  const minUpperVis = Math.min(...upperVis);
  const minCoreVis = Math.min(ls.visibility ?? 0, rs.visibility ?? 0, lh.visibility ?? 0, rh.visibility ?? 0);
  const minAnkleVis = Math.min(la.visibility ?? 0, ra.visibility ?? 0);
  const minKneeVis = Math.min(lk.visibility ?? 0, rk.visibility ?? 0);

  // Check dim lighting / low overall confidence
  if (avgUpperVis < 0.36) {
    return {
      ready: false,
      progress: 0,
      trackingMode: 'none',
      issue: 'dim_light',
      minVisibility: avgUpperVis,
      missingAnkles: true,
      tooClose: false,
      missingParts: ['clear lighting'],
      message: {
        'en-IN': 'Turn on a light or face a window for clear tracking',
        'ml-IN': 'വ്യക്തമായ ട്രാക്കിംഗിനായി വെളിച്ചം കൂട്ടൂ',
        'hi-IN': 'साफ ट्रैकिंग के लिए रोशनी बढ़ाएं या खिड़की की ओर मुड़ें',
      },
      spokenGuidance: {
        'en-IN': 'The room looks a bit dim. Face a window or turn on a light so I can read your angles.',
        'ml-IN': 'വെളിച്ചം കുറവാണ്. ഒരു ലൈറ്റ് ഓണാക്കൂ അല്ലെങ്കിൽ ജനലിന് നേരെ നിൽക്കൂ.',
        'hi-IN': 'कमरे में रोशनी थोड़ी कम है। लाइट जलाएं या खिड़की की तरफ मुंह करें।',
      },
    };
  }

  // Head clipped at top edge
  if (nose.y < 0.055) {
    return {
      ready: false,
      progress: Math.max(0, holdProgress - 0.1),
      trackingMode: 'upper_only',
      issue: 'clipped_top',
      minVisibility: minUpperVis,
      missingAnkles: minAnkleVis < 0.42,
      tooClose: true,
      missingParts: ['head'],
      message: {
        'en-IN': 'Tilt camera slightly up — your head is clipped',
        'ml-IN': 'ക്യാമറ ചെറുതായി മുകളിലേക്ക് ഉയർത്തൂ — തല മുറിഞ്ഞുപോകുന്നു',
        'hi-IN': 'कैमरा थोड़ा ऊपर झुकाएं — आपका सिर कट रहा है',
      },
      spokenGuidance: {
        'en-IN': 'Tilt your phone slightly upward or step back a foot—your head is clipped at the top.',
        'ml-IN': 'ഫോൺ ചെറുതായി മുകളിലേക്ക് ചരിക്കൂ, നിങ്ങളുടെ തല മുകളിൽ മുറിഞ്ഞുപോകുന്നു.',
        'hi-IN': 'अपना फ़ोन थोड़ा ऊपर झुकाएं या एक कदम पीछे जाएं—आपका सिर ऊपर कट रहा है।',
      },
    };
  }

  // Left / right edge clipping (account for mirror mode so direction is intuitive!)
  const minX = Math.min(ls.x, rs.x, (lw.visibility ?? 0) > 0.45 ? lw.x : 0.5, (rw.visibility ?? 0) > 0.45 ? rw.x : 0.5);
  const maxX = Math.max(ls.x, rs.x, (lw.visibility ?? 0) > 0.45 ? lw.x : 0.5, (rw.visibility ?? 0) > 0.45 ? rw.x : 0.5);
  if (minX < 0.03) {
    const dir = mirrored ? 'left' : 'right';
    return {
      ready: true, // keep scoring upper body while nudging!
      progress: holdProgress,
      trackingMode: minAnkleVis >= 0.42 ? 'full' : 'upper_only',
      issue: mirrored ? 'clipped_right' : 'clipped_left',
      minVisibility: minCoreVis,
      missingAnkles: minAnkleVis < 0.42,
      tooClose: false,
      missingParts: [mirrored ? 'right edge arm' : 'left edge arm'],
      message: {
        'en-IN': `Step slightly ${dir} — your side is near the edge`,
        'ml-IN': 'ചെറുതായി മധ്യത്തിലേക്ക് മാറൂ — കൈ അരികിലാണ്',
        'hi-IN': 'थोड़ा बीच में आएं — आपकी बाजू किनारे पर कट रही है',
      },
      spokenGuidance: {
        'en-IN': `Shift one small step to your ${dir} so your whole guard stays inside the frame.`,
        'ml-IN': 'മധ്യത്തിലേക്ക് ഒരു ചെറിയ ചുവട് മാറൂ, കൈകൾ പൂർണ്ണമായി കാണട്ടെ.',
        'hi-IN': 'थोड़ा बीच में कदम रखें ताकि आपका पूरा गार्ड फ्रेम में दिखे।',
      },
    };
  }
  if (maxX > 0.97) {
    const dir = mirrored ? 'right' : 'left';
    return {
      ready: true,
      progress: holdProgress,
      trackingMode: minAnkleVis >= 0.42 ? 'full' : 'upper_only',
      issue: mirrored ? 'clipped_left' : 'clipped_right',
      minVisibility: minCoreVis,
      missingAnkles: minAnkleVis < 0.42,
      tooClose: false,
      missingParts: [mirrored ? 'left edge arm' : 'right edge arm'],
      message: {
        'en-IN': `Step slightly ${dir} — your side is near the edge`,
        'ml-IN': 'ചെറുതായി മധ്യത്തിലേക്ക് മാറൂ — കൈ അരികിലാണ്',
        'hi-IN': 'थोड़ा बीच में आएं — आपकी बाजू किनारे पर कट रही है',
      },
      spokenGuidance: {
        'en-IN': `Shift one small step to your ${dir} so your whole guard stays inside the frame.`,
        'ml-IN': 'മധ്യത്തിലേക്ക് ഒരു ചെറിയ ചുവട് മാറൂ, കൈകൾ പൂർണ്ണമായി കാണട്ടെ.',
        'hi-IN': 'थोड़ा बीच में कदम रखें ताकि आपका पूरा गार्ड फ्रेम में दिखे।',
      },
    };
  }

  const maxAnkleY = Math.max(la.y, ra.y);
  const bodySpan = maxAnkleY - nose.y;
  const missingParts: string[] = [];
  if (minKneeVis < 0.4) missingParts.push('knees');
  if (minAnkleVis < 0.42 || maxAnkleY > 0.975) missingParts.push('ankles');

  // Too far away (person tiny in frame)
  if (minAnkleVis >= 0.42 && bodySpan < 0.36) {
    return {
      ready: true,
      progress: holdProgress,
      trackingMode: 'full',
      issue: 'too_far',
      minVisibility: minAnkleVis,
      missingAnkles: false,
      tooClose: false,
      missingParts: [],
      message: {
        'en-IN': 'Step a little closer for sharper angle tracking',
        'ml-IN': 'കൂടുതൽ കൃത്യതയ്ക്ക് അല്പം കൂടി അടുത്തേക്ക് വരൂ',
        'hi-IN': 'सटीक ट्रैकिंग के लिए थोड़ा पास आएं',
      },
      spokenGuidance: {
        'en-IN': 'I can see you, but step a couple feet closer for sharper angle accuracy.',
        'ml-IN': 'കാണാൻ കഴിയുന്നുണ്ട്, കൂടുതൽ കൃത്യതയ്ക്ക് രണ്ടടി മുന്നിലേക്ക് വരൂ.',
        'hi-IN': 'आप दिख रहे हैं, लेकिन बेहतर सटीकता के लिए दो कदम पास आएं।',
      },
    };
  }

  // Graceful UPPER-BODY mode when closer to camera (knees/ankles missing)
  if (missingParts.length > 0 || minCoreVis < 0.4) {
    return {
      ready: true,
      progress: Math.max(0.65, holdProgress),
      trackingMode: 'upper_only',
      issue: 'missing_legs',
      minVisibility: Math.min(minUpperVis, minKneeVis),
      missingAnkles: true,
      tooClose: bodySpan > 0.92,
      missingParts,
      message: {
        'en-IN': `Upper-body active · Step back to see your ${missingParts.join(' & ')}`,
        'ml-IN': 'മുകൾഭാഗം ട്രാക്ക് ചെയ്യുന്നു · കാലുകൾ കാണാൻ പിന്നോട്ട് മാറൂ',
        'hi-IN': 'ऊपरी शरीर सक्रिय · पैर दिखाने के लिए थोड़ा पीछे हटें',
      },
      spokenGuidance: {
        'en-IN': `I am tracking your upper body and guard right now. Step back two feet when you want me to score your ${missingParts.join(' and ')}.`,
        'ml-IN': 'ഇപ്പോൾ ഞാൻ നിങ്ങളുടെ മുകൾഭാഗം മാത്രം പരിശോധിക്കുകയാണ്. കാലുകളും കാണാൻ കുറച്ചുകൂടി പിന്നിലേക്ക് മാറൂ.',
        'hi-IN': 'अभी मैं आपका ऊपरी शरीर ट्रैक कर रही हूँ। पैर भी जाँचने के लिए दो कदम पीछे हटें।',
      },
    };
  }

  return {
    ready: holdProgress >= 1,
    progress: clamp(holdProgress, 0, 1),
    trackingMode: 'full',
    issue: 'none',
    minVisibility: Math.min(minCoreVis, minAnkleVis),
    missingAnkles: false,
    tooClose: false,
    missingParts: [],
    message: {
      'en-IN': holdProgress >= 1 ? 'Full body locked' : 'Hold steady — locking full frame',
      'ml-IN': holdProgress >= 1 ? 'പൂർണ്ണ നില ഉറപ്പിച്ചു' : 'സ്ഥിരമായി നിൽക്കൂ…',
      'hi-IN': holdProgress >= 1 ? 'पूरा फ़्रेम लॉक' : 'स्थिर रहें — फ़्रेम लॉक हो रहा है',
    },
    spokenGuidance: {
      'en-IN': 'Full body locked clearly.',
      'ml-IN': 'നിങ്ങളുടെ പൂർണ്ണ ശരീരം ഇപ്പോൾ വ്യക്തമായി കാണാം.',
      'hi-IN': 'अब आपका पूरा शरीर साफ दिख रहा है।',
    },
  };
}

/**
 * Angle- and distance-proof stance evaluation.
 * Prefers metric 3D worldLandmarks when available; falls back cleanly to aspect-corrected 2D.
 * Gracefully filters to upper-body metrics when camera only sees torso & arms!
 */
export function evaluateStance(
  landmarks: NormalizedLandmark[],
  stance: StanceDefinition,
  aspect = 1,
  worldLandmarks?: NormalizedLandmark[] | null,
  trackingMode: 'full' | 'upper_only' = 'full',
): PoseEvaluation {
  const has3D = Boolean(worldLandmarks && worldLandmarks.length >= 33);
  const src = has3D ? worldLandmarks! : landmarks;
  const viewAngle = detectViewAngle(landmarks, aspect);

  const ang = (aIdx: number, bIdx: number, cIdx: number) =>
    has3D
      ? jointAngle3DDeg(src[aIdx], src[bIdx], src[cIdx])
      : jointAngleDeg(src[aIdx], src[bIdx], src[cIdx], aspect);

  const leftKnee = ang(LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE);
  const rightKnee = ang(LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE);

  // Auto-detect front/lead leg so left-facing and right-facing work identically
  const frontSide: 'left' | 'right' = leftKnee <= rightKnee ? 'left' : 'right';
  const frontKnee = frontSide === 'left' ? leftKnee : rightKnee;
  const backKnee = frontSide === 'left' ? rightKnee : leftKnee;

  const leftElbow = ang(LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST);
  const rightElbow = ang(LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST);

  const trunkArm = Math.max(leftElbow, rightElbow);
  const trunkIsLeft = leftElbow >= rightElbow;
  const avgElbow = (leftElbow + rightElbow) * 0.5;
  const sharpElbow = Math.min(leftElbow, rightElbow);

  const tilt = torsoTiltDeg(src, aspect, has3D);

  // Distance- & angle-proof stance width ratio (3D metric when available!)
  let stanceWidthRatio: number;
  if (has3D) {
    const sw3 = Math.max(0.18, dist3D(src[LM.LEFT_SHOULDER], src[LM.RIGHT_SHOULDER]));
    const aw3 = dist3D(src[LM.LEFT_ANKLE], src[LM.RIGHT_ANKLE]);
    stanceWidthRatio = aw3 / sw3;
  } else {
    const shoulderWidth = Math.max(
      0.04,
      dist2D(
        { ...landmarks[LM.LEFT_SHOULDER], x: landmarks[LM.LEFT_SHOULDER].x * aspect },
        { ...landmarks[LM.RIGHT_SHOULDER], x: landmarks[LM.RIGHT_SHOULDER].x * aspect },
      ),
    );
    const ankleWidth = dist2D(
      { ...landmarks[LM.LEFT_ANKLE], x: landmarks[LM.LEFT_ANKLE].x * aspect },
      { ...landmarks[LM.RIGHT_ANKLE], x: landmarks[LM.RIGHT_ANKLE].x * aspect },
    );
    const hipWidth = Math.max(
      0.03,
      dist2D(
        { ...landmarks[LM.LEFT_HIP], x: landmarks[LM.LEFT_HIP].x * aspect },
        { ...landmarks[LM.RIGHT_HIP], x: landmarks[LM.RIGHT_HIP].x * aspect },
      ),
    );
    stanceWidthRatio = ankleWidth / Math.max(shoulderWidth, hipWidth * 1.25);
  }

  const rawValues: Record<string, number> = {
    front_knee: frontKnee,
    back_leg: backKnee,
    back_knee: backKnee,
    stance_knee: Math.max(leftKnee, rightKnee),
    left_knee: leftKnee,
    right_knee: rightKnee,
    torso_tilt: tilt,
    trunk_arm: trunkArm,
    guard_arms: avgElbow,
    elbow_guard: sharpElbow,
    stance_width: stanceWidthRatio,
  };

  const anchorMap: Record<string, number> = {
    frontKnee: frontSide === 'left' ? LM.LEFT_KNEE : LM.RIGHT_KNEE,
    backKnee: frontSide === 'left' ? LM.RIGHT_KNEE : LM.LEFT_KNEE,
    leftKnee: LM.LEFT_KNEE,
    rightKnee: LM.RIGHT_KNEE,
    hip: frontSide === 'left' ? LM.LEFT_HIP : LM.RIGHT_HIP,
    frontElbow:
      trunkIsLeft && (stance.id === 'gaja' || stance.id === 'surya' || stance.id === 'aagey' || stance.id === 'matsya' || stance.id === 'rdl' || stance.id === 'plank' || stance.id === 'ohp')
        ? LM.LEFT_ELBOW
        : !trunkIsLeft && (stance.id === 'gaja' || stance.id === 'surya' || stance.id === 'aagey' || stance.id === 'matsya' || stance.id === 'rdl' || stance.id === 'plank' || stance.id === 'ohp')
          ? LM.RIGHT_ELBOW
          : frontSide === 'left'
            ? LM.LEFT_ELBOW
            : LM.RIGHT_ELBOW,
    backElbow: frontSide === 'left' ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW,
    shoulder: frontSide === 'left' ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER,
  };

  // In upper_only mode (e.g. laptop 3ft away), gracefully score ONLY visible upper-body joints!
  const activeDefs =
    trackingMode === 'upper_only'
      ? stance.metrics.filter((m) => !LOWER_METRIC_IDS.has(m.id))
      : stance.metrics;
  const defsToScore = activeDefs.length > 0 ? activeDefs : stance.metrics;

  let weightedScore = 0;
  let totalWeight = 0;
  const computed: ComputedMetric[] = [];

  for (const def of defsToScore) {
    const actual = rawValues[def.id] ?? def.target;
    const diff = actual - def.target;
    const absDiff = Math.abs(diff);

    // Slightly more forgiving tolerance at diagonal/side angles in 2D fallback
    const anglePad = !has3D && viewAngle !== 'front' ? 1.15 : 1;
    const tol = def.tolerance * anglePad;
    const soft = tol * 0.48;
    const hard = tol * 2.45;
    const accuracy = absDiff <= soft ? 1 : clamp(1 - (absDiff - soft) / (hard - soft), 0, 1);

    const direction: 'low' | 'high' | 'ok' =
      absDiff <= tol * 0.82 ? 'ok' : diff < 0 ? 'low' : 'high';

    computed.push({
      id: def.id,
      label: def.label,
      actual,
      target: def.target,
      tolerance: def.tolerance,
      unit: def.unit,
      diff,
      accuracy,
      anchorIndex: anchorMap[def.anchorLandmark] ?? LM.LEFT_KNEE,
      direction,
      fallbackCue: {
        'en-IN': direction === 'low' ? def.cues['en-IN'].low : def.cues['en-IN'].high,
        'ml-IN': direction === 'low' ? def.cues['ml-IN'].low : def.cues['ml-IN'].high,
        'hi-IN': direction === 'low' ? def.cues['hi-IN'].low : def.cues['hi-IN'].high,
      },
    });

    weightedScore += accuracy * def.weight;
    totalWeight += def.weight;
  }

  const score = Math.round((weightedScore / Math.max(totalWeight, 1e-5)) * 100);
  const offMetrics = computed.filter((m) => m.direction !== 'ok');
  offMetrics.sort((a, b) => a.accuracy - b.accuracy);

  return {
    stanceId: stance.id,
    score: clamp(score, 0, 100),
    metrics: computed,
    worstMetric: offMetrics[0] ?? null,
    inTargetZone: score >= 80,
    frontSide,
    trackingMode,
    viewAngle,
    used3D: has3D,
  };
}

/**
 * Smooth marigold brass (#f3c04f) -> oxidized patina emerald (#3ad197) color interpolation.
 */
export function matchColor(accuracy: number, alpha = 1): string {
  const t = clamp(accuracy, 0, 1);
  const r = Math.round(243 + (58 - 243) * t);
  const g = Math.round(192 + (209 - 192) * t);
  const b = Math.round(79 + (151 - 79) * t);
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
