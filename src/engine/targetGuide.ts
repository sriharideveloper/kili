import type { NormalizedLandmark, PoseEvaluation, StanceId } from '../types';
import { LM, midpoint } from './poseMath';

export interface GuideVector {
  id: string;
  from: NormalizedLandmark;
  to: NormalizedLandmark;
  shortLabel: string;
  accuracy: number;
  priority: number;
}

export interface TargetGuide {
  ghost: NormalizedLandmark[];
  arrows: GuideVector[];
}

interface JointOffsets {
  shoulder: [number, number];
  lShoulder: [number, number];
  rShoulder: [number, number];
  lElbow: [number, number];
  rElbow: [number, number];
  lWrist: [number, number];
  rWrist: [number, number];
  lHip: [number, number];
  rHip: [number, number];
  lKnee: [number, number];
  rKnee: [number, number];
  lAnkle: [number, number];
  rAnkle: [number, number];
  nose: [number, number];
}

/**
 * Canonical body-proportion target poses expressed relative to the hip midpoint (0, 0),
 * scaled by the user's torso-to-ankle height (1.0 unit ≈ hip-to-ankle vertical span).
 * Authored with +x = facing/lead direction; automatically mirrored for left-facing users.
 */
const LUNGE_TEMPLATE: JointOffsets = {
  nose: [0.34, -0.96], shoulder: [0.20, -0.68], lShoulder: [0.06, -0.68], rShoulder: [0.30, -0.68],
  lElbow: [-0.22, -0.44], rElbow: [0.68, -0.68], lWrist: [-0.36, -0.68], rWrist: [1.14, -0.74],
  lHip: [-0.10, 0.0], rHip: [0.10, 0.0], lKnee: [-0.46, 0.48], rKnee: [0.64, 0.24],
  lAnkle: [-0.88, 0.96], rAnkle: [0.64, 0.96],
};

const SQUAT_TEMPLATE: JointOffsets = {
  nose: [0.0, -1.04], shoulder: [0.0, -0.72], lShoulder: [-0.28, -0.72], rShoulder: [0.28, -0.72],
  lElbow: [-0.58, -0.34], rElbow: [0.58, -0.34], lWrist: [-0.38, -0.22], rWrist: [0.38, -0.22],
  lHip: [-0.22, 0.0], rHip: [0.22, 0.0], lKnee: [-0.74, 0.24], rKnee: [0.74, 0.24],
  lAnkle: [-0.62, 0.96], rAnkle: [0.62, 0.96],
};

const GUARD_STAGGER_TEMPLATE: JointOffsets = {
  nose: [0.02, -0.98], shoulder: [0.0, -0.68], lShoulder: [-0.26, -0.68], rShoulder: [0.26, -0.68],
  lElbow: [-0.58, -0.40], rElbow: [0.60, -0.42], lWrist: [-0.90, -0.64], rWrist: [0.92, -0.68],
  lHip: [-0.18, 0.0], rHip: [0.18, 0.02], lKnee: [-0.50, 0.44], rKnee: [0.68, 0.26],
  lAnkle: [-0.54, 0.96], rAnkle: [0.60, 0.96],
};

const UPRIGHT_GUARD_TEMPLATE: JointOffsets = {
  nose: [0.0, -0.96], shoulder: [0.0, -0.68], lShoulder: [-0.24, -0.68], rShoulder: [0.24, -0.68],
  lElbow: [-0.52, -0.34], rElbow: [0.52, -0.34], lWrist: [-0.78, -0.62], rWrist: [0.78, -0.62],
  lHip: [-0.16, 0.0], rHip: [0.16, 0.0], lKnee: [-0.22, 0.50], rKnee: [0.26, 0.50],
  lAnkle: [-0.24, 0.98], rAnkle: [0.26, 0.98],
};

const HINGE_TEMPLATE: JointOffsets = {
  nose: [0.76, -0.56], shoulder: [0.58, -0.44], lShoulder: [0.48, -0.44], rShoulder: [0.66, -0.42],
  lElbow: [0.52, 0.06], rElbow: [0.68, 0.08], lWrist: [0.52, 0.56], rWrist: [0.68, 0.58],
  lHip: [-0.08, 0.0], rHip: [0.08, 0.0], lKnee: [0.26, 0.46], rKnee: [0.40, 0.46],
  lAnkle: [0.12, 0.94], rAnkle: [0.28, 0.94],
};

const SHIELD_TEMPLATE: JointOffsets = {
  nose: [0.02, -0.96], shoulder: [0.0, -0.68], lShoulder: [-0.28, -0.68], rShoulder: [0.28, -0.68],
  lElbow: [-0.60, -0.36], rElbow: [0.60, -0.36], lWrist: [-0.46, -0.84], rWrist: [0.46, -0.84],
  lHip: [-0.18, 0.0], rHip: [0.18, 0.0], lKnee: [-0.48, 0.48], rKnee: [0.54, 0.44],
  lAnkle: [-0.40, 0.96], rAnkle: [0.48, 0.96],
};

const OVERHEAD_TEMPLATE: JointOffsets = {
  nose: [0.0, -0.96], shoulder: [0.0, -0.68], lShoulder: [-0.26, -0.68], rShoulder: [0.26, -0.68],
  lElbow: [-0.30, -1.04], rElbow: [0.30, -1.04], lWrist: [-0.28, -1.40], rWrist: [0.28, -1.40],
  lHip: [-0.16, 0.0], rHip: [0.16, 0.0], lKnee: [-0.20, 0.50], rKnee: [0.20, 0.50],
  lAnkle: [-0.22, 0.96], rAnkle: [0.22, 0.96],
};

const CANONICAL_TARGETS: Record<StanceId, JointOffsets> = {
  // Kalaripayattu (8)
  gaja: LUNGE_TEMPLATE,
  ashwa: SQUAT_TEMPLATE,
  simha: GUARD_STAGGER_TEMPLATE,
  kukkuda: UPRIGHT_GUARD_TEMPLATE,
  mayura: UPRIGHT_GUARD_TEMPLATE,
  sarpa: LUNGE_TEMPLATE,
  marjara: GUARD_STAGGER_TEMPLATE,
  matsya: LUNGE_TEMPLATE,
  // Silambam (8)
  surya: LUNGE_TEMPLATE,
  vettu: GUARD_STAGGER_TEMPLATE,
  kumbam: SQUAT_TEMPLATE,
  mayil: UPRIGHT_GUARD_TEMPLATE,
  kili_nilai: UPRIGHT_GUARD_TEMPLATE,
  puli: GUARD_STAGGER_TEMPLATE,
  aamai: SQUAT_TEMPLATE,
  naagam: OVERHEAD_TEMPLATE,
  // Gatka (8)
  aagey: LUNGE_TEMPLATE,
  peechy: GUARD_STAGGER_TEMPLATE,
  chaunk: SQUAT_TEMPLATE,
  veer: LUNGE_TEMPLATE,
  sajja: GUARD_STAGGER_TEMPLATE,
  khabba: GUARD_STAGGER_TEMPLATE,
  dhaal: SHIELD_TEMPLATE,
  chakkar: UPRIGHT_GUARD_TEMPLATE,
  // Gym Form (8)
  squat: SQUAT_TEMPLATE,
  rdl: HINGE_TEMPLATE,
  plank: UPRIGHT_GUARD_TEMPLATE,
  lunge: LUNGE_TEMPLATE,
  sumo: SQUAT_TEMPLATE,
  ohp: OVERHEAD_TEMPLATE,
  lat_lunge: LUNGE_TEMPLATE,
  w_raise: UPRIGHT_GUARD_TEMPLATE,
  // Self-Defence (8)
  fence: GUARD_STAGGER_TEMPLATE,
  shield: SHIELD_TEMPLATE,
  knee_base: GUARD_STAGGER_TEMPLATE,
  escape_base: SQUAT_TEMPLATE,
  wrist_break: SHIELD_TEMPLATE,
  shove_stop: LUNGE_TEMPLATE,
  pivot_step: GUARD_STAGGER_TEMPLATE,
  seated_guard: UPRIGHT_GUARD_TEMPLATE,
};

function makeEmpty(): NormalizedLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
}

function getLabel(metricId: string, direction: 'low' | 'high' | 'ok'): string {
  if (metricId === 'front_knee' || metricId === 'left_knee' || metricId === 'right_knee') {
    return direction === 'high' ? 'SINK LOWER' : 'LIFT UP';
  }
  if (metricId === 'back_leg' || metricId === 'back_knee' || metricId === 'stance_knee') {
    return direction === 'low' ? 'EXTEND LEG' : 'SOFTEN';
  }
  if (metricId === 'trunk_arm') return 'REACH OUT';
  if (metricId === 'guard_arms' || metricId === 'elbow_guard') {
    return direction === 'high' ? 'BEND GUARD' : 'OPEN GUARD';
  }
  if (metricId === 'torso_tilt') return direction === 'high' ? 'CHEST UP' : 'LEAN IN';
  if (metricId === 'stance_width') return direction === 'low' ? 'STEP WIDER' : 'STEP IN';
  return 'ADJUST';
}

/**
 * Generates an anchor-scaled ghost target pose + directional movement arrows
 * mapped directly onto the user's real live camera proportions.
 */
export function buildTargetGuide(
  landmarks: NormalizedLandmark[],
  evaluation: PoseEvaluation,
  aspect = 1,
): TargetGuide {
  const canonical = CANONICAL_TARGETS[evaluation.stanceId];
  const hipMid = midpoint(landmarks[LM.LEFT_HIP], landmarks[LM.RIGHT_HIP]);
  const shoulderMid = midpoint(landmarks[LM.LEFT_SHOULDER], landmarks[LM.RIGHT_SHOULDER]);
  const ankleMid = midpoint(landmarks[LM.LEFT_ANKLE], landmarks[LM.RIGHT_ANKLE]);

  // Anchor vertically at the average ankle Y when visible, or keep hip anchored cleanly
  const hipToAnkle = Math.max(0.14, Math.abs(ankleMid.y - hipMid.y));
  const torsoLen = Math.max(0.12, Math.abs(hipMid.y - shoulderMid.y));
  const scaleY = Math.max(0.18, Math.min(0.42, (hipToAnkle + torsoLen * 1.32) * 0.52));
  const scaleX = scaleY / Math.max(0.4, aspect);

  // Drop hip target lower for deep lunges/squats so ghost visually pulls you down!
  const deepLunge = new Set<StanceId>(['gaja', 'surya', 'aagey', 'veer', 'lunge', 'sarpa', 'matsya', 'lat_lunge', 'shove_stop']);
  const deepSquat = new Set<StanceId>(['ashwa', 'kumbam', 'chaunk', 'squat', 'escape_base', 'aamai', 'sumo']);
  const staggerGuard = new Set<StanceId>(['simha', 'vettu', 'peechy', 'knee_base', 'shield', 'fence', 'marjara', 'puli', 'sajja', 'khabba', 'dhaal', 'wrist_break', 'pivot_step']);
  const depthDrop = deepLunge.has(evaluation.stanceId)
    ? scaleY * 0.16
    : deepSquat.has(evaluation.stanceId)
      ? scaleY * 0.14
      : staggerGuard.has(evaluation.stanceId)
        ? scaleY * 0.08
        : 0;

  // Target hip anchor sits slightly lower relative to feet (anchored near user's actual ankles!)
  const anchorX = hipMid.x;
  const anchorY =
    ankleMid.y > hipMid.y + 0.1
      ? Math.max(hipMid.y + depthDrop * 0.45, ankleMid.y - scaleY * 0.96)
      : hipMid.y + depthDrop;

  // Mirror horizontally if the user's lead (more-bent) leg is on the left side of the image
  const asymmetric = new Set<StanceId>(['gaja', 'simha', 'surya', 'vettu', 'aagey', 'peechy', 'veer', 'lunge', 'fence', 'knee_base', 'rdl', 'sarpa', 'marjara', 'matsya', 'puli', 'sajja', 'khabba', 'lat_lunge', 'shove_stop', 'pivot_step']);
  const flip = asymmetric.has(evaluation.stanceId)
    ? evaluation.frontSide === 'left'
      ? -1
      : 1
    : 1;

  const project = ([ox, oy]: [number, number]): NormalizedLandmark => ({
    x: anchorX + ox * flip * scaleX,
    y: anchorY + oy * scaleY,
    z: 0,
    visibility: 1,
  });

  const ghost = makeEmpty();
  ghost[LM.NOSE] = project(canonical.nose);
  ghost[LM.LEFT_SHOULDER] = project(flip === 1 ? canonical.lShoulder : canonical.rShoulder);
  ghost[LM.RIGHT_SHOULDER] = project(flip === 1 ? canonical.rShoulder : canonical.lShoulder);
  ghost[LM.LEFT_ELBOW] = project(flip === 1 ? canonical.lElbow : canonical.rElbow);
  ghost[LM.RIGHT_ELBOW] = project(flip === 1 ? canonical.rElbow : canonical.lElbow);
  ghost[LM.LEFT_WRIST] = project(flip === 1 ? canonical.lWrist : canonical.rWrist);
  ghost[LM.RIGHT_WRIST] = project(flip === 1 ? canonical.rWrist : canonical.lWrist);
  ghost[LM.LEFT_HIP] = project(flip === 1 ? canonical.lHip : canonical.rHip);
  ghost[LM.RIGHT_HIP] = project(flip === 1 ? canonical.rHip : canonical.lHip);
  ghost[LM.LEFT_KNEE] = project(flip === 1 ? canonical.lKnee : canonical.rKnee);
  ghost[LM.RIGHT_KNEE] = project(flip === 1 ? canonical.rKnee : canonical.lKnee);
  ghost[LM.LEFT_ANKLE] = project(flip === 1 ? canonical.lAnkle : canonical.rAnkle);
  ghost[LM.RIGHT_ANKLE] = project(flip === 1 ? canonical.rAnkle : canonical.lAnkle);
  ghost[LM.LEFT_FOOT_INDEX] = {
    x: ghost[LM.LEFT_ANKLE].x + (flip === 1 ? -0.04 : 0.06) * scaleX,
    y: ghost[LM.LEFT_ANKLE].y + 0.02 * scaleY,
    z: 0,
    visibility: 1,
  };
  ghost[LM.RIGHT_FOOT_INDEX] = {
    x: ghost[LM.RIGHT_ANKLE].x + (flip === 1 ? 0.08 : -0.04) * scaleX,
    y: ghost[LM.RIGHT_ANKLE].y + 0.02 * scaleY,
    z: 0,
    visibility: 1,
  };

  // Build up to 2 crisp directional movement arrows for off-target metrics
  const arrows: GuideVector[] = [];
  const offMetrics = evaluation.metrics
    .filter((m) => m.direction !== 'ok')
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 2);

  for (const m of offMetrics) {
    let fromIdx = m.anchorIndex;
    let toPoint = ghost[fromIdx];

    if (m.id === 'trunk_arm') {
      // Point straight from the user's lead wrist out toward the extended trunk position
      fromIdx = m.anchorIndex === LM.LEFT_ELBOW ? LM.LEFT_WRIST : LM.RIGHT_WRIST;
      toPoint = ghost[fromIdx];
    } else if (m.id === 'guard_arms' || m.id === 'elbow_guard') {
      fromIdx = evaluation.frontSide === 'left' ? LM.LEFT_WRIST : LM.RIGHT_WRIST;
      toPoint = ghost[fromIdx];
    } else if (m.id === 'stance_width') {
      // Point outward from the ankles in Ashwa/Kukkuda
      const leftFrom = landmarks[LM.LEFT_ANKLE];
      const rightFrom = landmarks[LM.RIGHT_ANKLE];
      const dirLeft = m.direction === 'low' ? -1 : 1;
      arrows.push({
        id: `${m.id}_l`,
        from: leftFrom,
        to: { x: leftFrom.x + dirLeft * 0.075 * scaleX * 3, y: leftFrom.y, z: 0, visibility: 1 },
        shortLabel: getLabel(m.id, m.direction),
        accuracy: m.accuracy,
        priority: 1,
      });
      arrows.push({
        id: `${m.id}_r`,
        from: rightFrom,
        to: { x: rightFrom.x - dirLeft * 0.075 * scaleX * 3, y: rightFrom.y, z: 0, visibility: 1 },
        shortLabel: '',
        accuracy: m.accuracy,
        priority: 2,
      });
      continue;
    } else if (m.id === 'torso_tilt') {
      // Point from shoulder midpoint toward target shoulder midpoint
      const fromMid = midpoint(landmarks[LM.LEFT_SHOULDER], landmarks[LM.RIGHT_SHOULDER]);
      const toMid = midpoint(ghost[LM.LEFT_SHOULDER], ghost[LM.RIGHT_SHOULDER]);
      arrows.push({
        id: m.id,
        from: fromMid,
        to: toMid,
        shortLabel: getLabel(m.id, m.direction),
        accuracy: m.accuracy,
        priority: arrows.length + 1,
      });
      continue;
    }

    const from = landmarks[fromIdx];
    if (!from || !toPoint) continue;
    const dist = Math.hypot((toPoint.x - from.x) * aspect, toPoint.y - from.y);
    if (dist < 0.025) continue;

    arrows.push({
      id: m.id,
      from,
      to: toPoint,
      shortLabel: getLabel(m.id, m.direction),
      accuracy: m.accuracy,
      priority: arrows.length + 1,
    });
  }

  return { ghost, arrows };
}
