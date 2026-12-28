import type { NormalizedLandmark, StanceId } from '../types';
import { LM } from './poseMath';

type Point2 = [number, number];

function createEmptyLandmarks(): NormalizedLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.96 }));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function setPt(arr: NormalizedLandmark[], idx: number, p: Point2, z = 0): void {
  arr[idx] = { x: p[0], y: p[1], z, visibility: 0.96 };
}

interface PoseShape {
  nose: Point2;
  lShoulder: Point2;
  rShoulder: Point2;
  lElbow: Point2;
  rElbow: Point2;
  lWrist: Point2;
  rWrist: Point2;
  lHip: Point2;
  rHip: Point2;
  lKnee: Point2;
  rKnee: Point2;
  lAnkle: Point2;
  rAnkle: Point2;
  lFoot: Point2;
  rFoot: Point2;
}

const TARGET_SHAPES: Record<StanceId, PoseShape> = {
  /* === Kalaripayattu === */
  gaja: {
    nose: [0.58, 0.25], lShoulder: [0.47, 0.34], rShoulder: [0.54, 0.34],
    lElbow: [0.39, 0.43], rElbow: [0.68, 0.34], lWrist: [0.35, 0.34], rWrist: [0.83, 0.31],
    lHip: [0.41, 0.56], rHip: [0.46, 0.56], lKnee: [0.29, 0.72], rKnee: [0.68, 0.61],
    lAnkle: [0.16, 0.87], rAnkle: [0.66, 0.87], lFoot: [0.20, 0.89], rFoot: [0.73, 0.89],
  },
  ashwa: {
    nose: [0.50, 0.23], lShoulder: [0.41, 0.33], rShoulder: [0.59, 0.33],
    lElbow: [0.31, 0.45], rElbow: [0.69, 0.45], lWrist: [0.38, 0.49], rWrist: [0.62, 0.49],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.24, 0.63], rKnee: [0.76, 0.63],
    lAnkle: [0.30, 0.87], rAnkle: [0.70, 0.87], lFoot: [0.24, 0.89], rFoot: [0.76, 0.89],
  },
  simha: {
    nose: [0.51, 0.19], lShoulder: [0.41, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.30, 0.39], rElbow: [0.70, 0.38], lWrist: [0.18, 0.30], rWrist: [0.83, 0.28],
    lHip: [0.44, 0.52], rHip: [0.56, 0.53], lKnee: [0.32, 0.68], rKnee: [0.74, 0.61],
    lAnkle: [0.31, 0.87], rAnkle: [0.71, 0.87], lFoot: [0.26, 0.89], rFoot: [0.77, 0.89],
  },
  kukkuda: {
    nose: [0.50, 0.15], lShoulder: [0.41, 0.25], rShoulder: [0.59, 0.25],
    lElbow: [0.31, 0.38], rElbow: [0.69, 0.38], lWrist: [0.21, 0.27], rWrist: [0.79, 0.27],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.42, 0.68], rKnee: [0.60, 0.68],
    lAnkle: [0.41, 0.87], rAnkle: [0.60, 0.87], lFoot: [0.37, 0.89], rFoot: [0.65, 0.89],
  },

  /* === Silambam === */
  surya: {
    nose: [0.56, 0.22], lShoulder: [0.45, 0.32], rShoulder: [0.55, 0.32],
    lElbow: [0.35, 0.42], rElbow: [0.68, 0.31], lWrist: [0.27, 0.32], rWrist: [0.81, 0.23],
    lHip: [0.42, 0.54], rHip: [0.48, 0.54], lKnee: [0.29, 0.71], rKnee: [0.69, 0.62],
    lAnkle: [0.18, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.22, 0.89], rFoot: [0.74, 0.89],
  },
  vettu: {
    nose: [0.52, 0.20], lShoulder: [0.41, 0.30], rShoulder: [0.58, 0.30],
    lElbow: [0.31, 0.42], rElbow: [0.68, 0.41], lWrist: [0.20, 0.34], rWrist: [0.79, 0.31],
    lHip: [0.43, 0.53], rHip: [0.54, 0.53], lKnee: [0.32, 0.68], rKnee: [0.71, 0.62],
    lAnkle: [0.30, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.26, 0.89], rFoot: [0.75, 0.89],
  },
  kumbam: {
    nose: [0.50, 0.23], lShoulder: [0.41, 0.33], rShoulder: [0.59, 0.33],
    lElbow: [0.31, 0.45], rElbow: [0.69, 0.45], lWrist: [0.25, 0.37], rWrist: [0.75, 0.37],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.25, 0.64], rKnee: [0.75, 0.64],
    lAnkle: [0.31, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.25, 0.89], rFoot: [0.75, 0.89],
  },
  mayil: {
    nose: [0.50, 0.16], lShoulder: [0.41, 0.26], rShoulder: [0.59, 0.26],
    lElbow: [0.29, 0.35], rElbow: [0.71, 0.35], lWrist: [0.18, 0.22], rWrist: [0.82, 0.22],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.40, 0.68], rKnee: [0.62, 0.67],
    lAnkle: [0.39, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.35, 0.89], rFoot: [0.67, 0.89],
  },

  /* === Gatka === */
  aagey: {
    nose: [0.56, 0.23], lShoulder: [0.44, 0.33], rShoulder: [0.55, 0.33],
    lElbow: [0.33, 0.44], rElbow: [0.68, 0.32], lWrist: [0.25, 0.34], rWrist: [0.80, 0.21],
    lHip: [0.42, 0.55], rHip: [0.48, 0.55], lKnee: [0.29, 0.71], rKnee: [0.69, 0.62],
    lAnkle: [0.18, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.22, 0.89], rFoot: [0.74, 0.89],
  },
  peechy: {
    nose: [0.48, 0.20], lShoulder: [0.39, 0.30], rShoulder: [0.56, 0.30],
    lElbow: [0.29, 0.41], rElbow: [0.67, 0.41], lWrist: [0.20, 0.30], rWrist: [0.77, 0.31],
    lHip: [0.42, 0.53], rHip: [0.54, 0.53], lKnee: [0.28, 0.66], rKnee: [0.70, 0.65],
    lAnkle: [0.31, 0.87], rAnkle: [0.71, 0.87], lFoot: [0.27, 0.89], rFoot: [0.76, 0.89],
  },
  chaunk: {
    nose: [0.50, 0.22], lShoulder: [0.41, 0.32], rShoulder: [0.59, 0.32],
    lElbow: [0.30, 0.43], rElbow: [0.70, 0.43], lWrist: [0.24, 0.31], rWrist: [0.76, 0.31],
    lHip: [0.43, 0.55], rHip: [0.57, 0.55], lKnee: [0.26, 0.65], rKnee: [0.74, 0.65],
    lAnkle: [0.32, 0.87], rAnkle: [0.68, 0.87], lFoot: [0.26, 0.89], rFoot: [0.74, 0.89],
  },
  veer: {
    nose: [0.54, 0.22], lShoulder: [0.43, 0.32], rShoulder: [0.56, 0.32],
    lElbow: [0.31, 0.43], rElbow: [0.69, 0.40], lWrist: [0.18, 0.37], rWrist: [0.82, 0.30],
    lHip: [0.42, 0.55], rHip: [0.50, 0.55], lKnee: [0.29, 0.72], rKnee: [0.71, 0.62],
    lAnkle: [0.18, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.22, 0.89], rFoot: [0.76, 0.89],
  },

  /* === Gym Form Correction === */
  squat: {
    nose: [0.51, 0.25], lShoulder: [0.41, 0.35], rShoulder: [0.59, 0.35],
    lElbow: [0.38, 0.49], rElbow: [0.62, 0.49], lWrist: [0.45, 0.39], rWrist: [0.55, 0.39],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.26, 0.63], rKnee: [0.74, 0.63],
    lAnkle: [0.34, 0.87], rAnkle: [0.66, 0.87], lFoot: [0.28, 0.89], rFoot: [0.72, 0.89],
  },
  rdl: {
    nose: [0.68, 0.38], lShoulder: [0.56, 0.42], rShoulder: [0.62, 0.43],
    lElbow: [0.58, 0.59], rElbow: [0.64, 0.60], lWrist: [0.58, 0.76], rWrist: [0.64, 0.77],
    lHip: [0.39, 0.57], rHip: [0.44, 0.57], lKnee: [0.45, 0.72], rKnee: [0.50, 0.72],
    lAnkle: [0.43, 0.87], rAnkle: [0.49, 0.87], lFoot: [0.50, 0.89], rFoot: [0.56, 0.89],
  },
  plank: {
    nose: [0.50, 0.16], lShoulder: [0.41, 0.26], rShoulder: [0.59, 0.26],
    lElbow: [0.36, 0.42], rElbow: [0.64, 0.42], lWrist: [0.33, 0.58], rWrist: [0.67, 0.58],
    lHip: [0.43, 0.50], rHip: [0.57, 0.50], lKnee: [0.41, 0.69], rKnee: [0.59, 0.69],
    lAnkle: [0.41, 0.87], rAnkle: [0.59, 0.87], lFoot: [0.37, 0.89], rFoot: [0.63, 0.89],
  },
  lunge: {
    nose: [0.52, 0.24], lShoulder: [0.43, 0.34], rShoulder: [0.55, 0.34],
    lElbow: [0.34, 0.46], rElbow: [0.64, 0.46], lWrist: [0.24, 0.38], rWrist: [0.74, 0.38],
    lHip: [0.43, 0.57], rHip: [0.51, 0.57], lKnee: [0.38, 0.81], rKnee: [0.70, 0.61],
    lAnkle: [0.19, 0.85], rAnkle: [0.70, 0.87], lFoot: [0.23, 0.89], rFoot: [0.76, 0.89],
  },

  /* === Self-Defence (Women's Safety) === */
  fence: {
    nose: [0.52, 0.18], lShoulder: [0.41, 0.28], rShoulder: [0.58, 0.28],
    lElbow: [0.32, 0.41], rElbow: [0.68, 0.40], lWrist: [0.20, 0.33], rWrist: [0.80, 0.30],
    lHip: [0.43, 0.52], rHip: [0.55, 0.52], lKnee: [0.36, 0.70], rKnee: [0.66, 0.68],
    lAnkle: [0.32, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.28, 0.89], rFoot: [0.73, 0.89],
  },
  shield: {
    nose: [0.51, 0.20], lShoulder: [0.41, 0.30], rShoulder: [0.59, 0.30],
    lElbow: [0.30, 0.41], rElbow: [0.70, 0.41], lWrist: [0.22, 0.29], rWrist: [0.78, 0.29],
    lHip: [0.44, 0.53], rHip: [0.56, 0.53], lKnee: [0.33, 0.70], rKnee: [0.69, 0.68],
    lAnkle: [0.38, 0.87], rAnkle: [0.64, 0.87], lFoot: [0.34, 0.89], rFoot: [0.70, 0.89],
  },
  knee_base: {
    nose: [0.53, 0.20], lShoulder: [0.42, 0.30], rShoulder: [0.58, 0.30],
    lElbow: [0.32, 0.42], rElbow: [0.68, 0.40], lWrist: [0.21, 0.34], rWrist: [0.80, 0.31],
    lHip: [0.43, 0.53], rHip: [0.54, 0.53], lKnee: [0.31, 0.69], rKnee: [0.72, 0.62],
    lAnkle: [0.27, 0.87], rAnkle: [0.70, 0.87], lFoot: [0.23, 0.89], rFoot: [0.76, 0.89],
  },
  escape_base: {
    nose: [0.50, 0.23], lShoulder: [0.41, 0.33], rShoulder: [0.59, 0.33],
    lElbow: [0.32, 0.46], rElbow: [0.68, 0.46], lWrist: [0.22, 0.39], rWrist: [0.78, 0.39],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.25, 0.66], rKnee: [0.75, 0.66],
    lAnkle: [0.30, 0.87], rAnkle: [0.70, 0.87], lFoot: [0.24, 0.89], rFoot: [0.76, 0.89],
  },
  /* === Expanded 20 forms (bringing library to 40!) === */
  mayura: {
    nose: [0.50, 0.15], lShoulder: [0.41, 0.25], rShoulder: [0.59, 0.25],
    lElbow: [0.29, 0.34], rElbow: [0.71, 0.34], lWrist: [0.18, 0.22], rWrist: [0.82, 0.22],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.41, 0.68], rKnee: [0.61, 0.67],
    lAnkle: [0.39, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.35, 0.89], rFoot: [0.67, 0.89],
  },
  sarpa: {
    nose: [0.60, 0.27], lShoulder: [0.48, 0.36], rShoulder: [0.55, 0.36],
    lElbow: [0.38, 0.44], rElbow: [0.69, 0.36], lWrist: [0.31, 0.36], rWrist: [0.84, 0.31],
    lHip: [0.40, 0.57], rHip: [0.46, 0.57], lKnee: [0.28, 0.72], rKnee: [0.68, 0.62],
    lAnkle: [0.16, 0.87], rAnkle: [0.66, 0.87], lFoot: [0.20, 0.89], rFoot: [0.73, 0.89],
  },
  marjara: {
    nose: [0.54, 0.22], lShoulder: [0.43, 0.32], rShoulder: [0.58, 0.32],
    lElbow: [0.33, 0.43], rElbow: [0.68, 0.42], lWrist: [0.22, 0.34], rWrist: [0.79, 0.32],
    lHip: [0.43, 0.54], rHip: [0.54, 0.54], lKnee: [0.31, 0.69], rKnee: [0.71, 0.62],
    lAnkle: [0.30, 0.87], rAnkle: [0.68, 0.87], lFoot: [0.26, 0.89], rFoot: [0.74, 0.89],
  },
  matsya: {
    nose: [0.58, 0.24], lShoulder: [0.46, 0.34], rShoulder: [0.55, 0.34],
    lElbow: [0.36, 0.43], rElbow: [0.69, 0.33], lWrist: [0.29, 0.34], rWrist: [0.84, 0.29],
    lHip: [0.41, 0.56], rHip: [0.47, 0.56], lKnee: [0.28, 0.72], rKnee: [0.68, 0.62],
    lAnkle: [0.16, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.20, 0.89], rFoot: [0.74, 0.89],
  },
  kili_nilai: {
    nose: [0.51, 0.19], lShoulder: [0.41, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.31, 0.41], rElbow: [0.69, 0.41], lWrist: [0.21, 0.31], rWrist: [0.79, 0.31],
    lHip: [0.43, 0.52], rHip: [0.56, 0.52], lKnee: [0.33, 0.69], rKnee: [0.68, 0.67],
    lAnkle: [0.36, 0.87], rAnkle: [0.65, 0.87], lFoot: [0.32, 0.89], rFoot: [0.70, 0.89],
  },
  puli: {
    nose: [0.53, 0.22], lShoulder: [0.42, 0.32], rShoulder: [0.58, 0.32],
    lElbow: [0.32, 0.43], rElbow: [0.68, 0.42], lWrist: [0.20, 0.33], rWrist: [0.80, 0.31],
    lHip: [0.43, 0.55], rHip: [0.54, 0.55], lKnee: [0.30, 0.70], rKnee: [0.72, 0.61],
    lAnkle: [0.28, 0.87], rAnkle: [0.68, 0.87], lFoot: [0.24, 0.89], rFoot: [0.74, 0.89],
  },
  aamai: {
    nose: [0.50, 0.25], lShoulder: [0.41, 0.35], rShoulder: [0.59, 0.35],
    lElbow: [0.31, 0.47], rElbow: [0.69, 0.47], lWrist: [0.22, 0.36], rWrist: [0.78, 0.36],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.26, 0.63], rKnee: [0.74, 0.63],
    lAnkle: [0.33, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.27, 0.89], rFoot: [0.73, 0.89],
  },
  naagam: {
    nose: [0.50, 0.16], lShoulder: [0.41, 0.26], rShoulder: [0.59, 0.26],
    lElbow: [0.29, 0.20], rElbow: [0.71, 0.20], lWrist: [0.18, 0.12], rWrist: [0.82, 0.12],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.41, 0.68], rKnee: [0.60, 0.68],
    lAnkle: [0.38, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.34, 0.89], rFoot: [0.67, 0.89],
  },
  sajja: {
    nose: [0.53, 0.21], lShoulder: [0.42, 0.31], rShoulder: [0.58, 0.31],
    lElbow: [0.32, 0.42], rElbow: [0.68, 0.41], lWrist: [0.21, 0.32], rWrist: [0.79, 0.30],
    lHip: [0.43, 0.54], rHip: [0.54, 0.54], lKnee: [0.31, 0.70], rKnee: [0.70, 0.62],
    lAnkle: [0.26, 0.87], rAnkle: [0.68, 0.87], lFoot: [0.22, 0.89], rFoot: [0.74, 0.89],
  },
  khabba: {
    nose: [0.47, 0.21], lShoulder: [0.42, 0.31], rShoulder: [0.58, 0.31],
    lElbow: [0.32, 0.41], rElbow: [0.68, 0.42], lWrist: [0.21, 0.30], rWrist: [0.79, 0.32],
    lHip: [0.46, 0.54], rHip: [0.57, 0.54], lKnee: [0.30, 0.62], rKnee: [0.69, 0.70],
    lAnkle: [0.32, 0.87], rAnkle: [0.74, 0.87], lFoot: [0.26, 0.89], rFoot: [0.78, 0.89],
  },
  dhaal: {
    nose: [0.50, 0.20], lShoulder: [0.41, 0.30], rShoulder: [0.59, 0.30],
    lElbow: [0.30, 0.41], rElbow: [0.70, 0.41], lWrist: [0.22, 0.28], rWrist: [0.78, 0.28],
    lHip: [0.44, 0.53], rHip: [0.56, 0.53], lKnee: [0.32, 0.69], rKnee: [0.69, 0.67],
    lAnkle: [0.35, 0.87], rAnkle: [0.66, 0.87], lFoot: [0.30, 0.89], rFoot: [0.71, 0.89],
  },
  chakkar: {
    nose: [0.50, 0.16], lShoulder: [0.41, 0.26], rShoulder: [0.59, 0.26],
    lElbow: [0.31, 0.38], rElbow: [0.69, 0.38], lWrist: [0.21, 0.27], rWrist: [0.79, 0.27],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.41, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.39, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.35, 0.89], rFoot: [0.67, 0.89],
  },
  sumo: {
    nose: [0.50, 0.24], lShoulder: [0.41, 0.34], rShoulder: [0.59, 0.34],
    lElbow: [0.36, 0.48], rElbow: [0.64, 0.48], lWrist: [0.45, 0.40], rWrist: [0.55, 0.40],
    lHip: [0.43, 0.56], rHip: [0.57, 0.56], lKnee: [0.23, 0.63], rKnee: [0.77, 0.63],
    lAnkle: [0.30, 0.87], rAnkle: [0.70, 0.87], lFoot: [0.23, 0.89], rFoot: [0.77, 0.89],
  },
  ohp: {
    nose: [0.50, 0.22], lShoulder: [0.41, 0.32], rShoulder: [0.59, 0.32],
    lElbow: [0.39, 0.19], rElbow: [0.61, 0.19], lWrist: [0.40, 0.06], rWrist: [0.60, 0.06],
    lHip: [0.44, 0.53], rHip: [0.56, 0.53], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.40, 0.88], rAnkle: [0.60, 0.88], lFoot: [0.36, 0.90], rFoot: [0.64, 0.90],
  },
  lat_lunge: {
    nose: [0.58, 0.24], lShoulder: [0.46, 0.34], rShoulder: [0.58, 0.34],
    lElbow: [0.38, 0.45], rElbow: [0.68, 0.45], lWrist: [0.44, 0.39], rWrist: [0.60, 0.39],
    lHip: [0.42, 0.56], rHip: [0.54, 0.56], lKnee: [0.30, 0.72], rKnee: [0.73, 0.62],
    lAnkle: [0.24, 0.87], rAnkle: [0.65, 0.87], lFoot: [0.20, 0.89], rFoot: [0.70, 0.89],
  },
  w_raise: {
    nose: [0.50, 0.17], lShoulder: [0.41, 0.27], rShoulder: [0.59, 0.27],
    lElbow: [0.31, 0.38], rElbow: [0.69, 0.38], lWrist: [0.20, 0.27], rWrist: [0.80, 0.27],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.43, 0.69], rKnee: [0.57, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.60, 0.87], lFoot: [0.36, 0.89], rFoot: [0.64, 0.89],
  },
  wrist_break: {
    nose: [0.52, 0.18], lShoulder: [0.41, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.30, 0.39], rElbow: [0.71, 0.38], lWrist: [0.21, 0.26], rWrist: [0.81, 0.27],
    lHip: [0.43, 0.52], rHip: [0.55, 0.52], lKnee: [0.36, 0.70], rKnee: [0.66, 0.67],
    lAnkle: [0.34, 0.87], rAnkle: [0.65, 0.87], lFoot: [0.30, 0.89], rFoot: [0.71, 0.89],
  },
  shove_stop: {
    nose: [0.56, 0.23], lShoulder: [0.45, 0.33], rShoulder: [0.55, 0.33],
    lElbow: [0.34, 0.43], rElbow: [0.69, 0.33], lWrist: [0.26, 0.34], rWrist: [0.82, 0.27],
    lHip: [0.42, 0.55], rHip: [0.48, 0.55], lKnee: [0.29, 0.71], rKnee: [0.68, 0.63],
    lAnkle: [0.19, 0.87], rAnkle: [0.67, 0.87], lFoot: [0.23, 0.89], rFoot: [0.74, 0.89],
  },
  pivot_step: {
    nose: [0.48, 0.18], lShoulder: [0.40, 0.28], rShoulder: [0.57, 0.28],
    lElbow: [0.30, 0.39], rElbow: [0.68, 0.39], lWrist: [0.20, 0.29], rWrist: [0.79, 0.29],
    lHip: [0.43, 0.52], rHip: [0.55, 0.52], lKnee: [0.34, 0.69], rKnee: [0.67, 0.67],
    lAnkle: [0.33, 0.87], rAnkle: [0.66, 0.87], lFoot: [0.29, 0.89], rFoot: [0.72, 0.89],
  },
  seated_guard: {
    nose: [0.50, 0.18], lShoulder: [0.41, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.31, 0.40], rElbow: [0.69, 0.40], lWrist: [0.21, 0.29], rWrist: [0.79, 0.29],
    lHip: [0.43, 0.52], rHip: [0.57, 0.52], lKnee: [0.36, 0.70], rKnee: [0.64, 0.70],
    lAnkle: [0.39, 0.87], rAnkle: [0.61, 0.87], lFoot: [0.35, 0.89], rFoot: [0.65, 0.89],
  },
};

const ERROR_SHAPES: Record<StanceId, PoseShape> = {
  gaja: {
    nose: [0.52, 0.18], lShoulder: [0.44, 0.28], rShoulder: [0.54, 0.28],
    lElbow: [0.38, 0.40], rElbow: [0.66, 0.36], lWrist: [0.36, 0.49], rWrist: [0.68, 0.23],
    lHip: [0.45, 0.50], rHip: [0.52, 0.51], lKnee: [0.39, 0.68], rKnee: [0.61, 0.67],
    lAnkle: [0.34, 0.87], rAnkle: [0.64, 0.87], lFoot: [0.37, 0.89], rFoot: [0.69, 0.89],
  },
  ashwa: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.37, 0.42], rElbow: [0.65, 0.42], lWrist: [0.40, 0.51], rWrist: [0.62, 0.51],
    lHip: [0.45, 0.50], rHip: [0.55, 0.50], lKnee: [0.41, 0.68], rKnee: [0.60, 0.68],
    lAnkle: [0.42, 0.87], rAnkle: [0.59, 0.87], lFoot: [0.38, 0.89], rFoot: [0.63, 0.89],
  },
  simha: {
    nose: [0.52, 0.17], lShoulder: [0.42, 0.27], rShoulder: [0.58, 0.27],
    lElbow: [0.37, 0.44], rElbow: [0.64, 0.44], lWrist: [0.34, 0.57], rWrist: [0.67, 0.57],
    lHip: [0.44, 0.49], rHip: [0.56, 0.49], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  kukkuda: {
    nose: [0.56, 0.20], lShoulder: [0.44, 0.30], rShoulder: [0.60, 0.30],
    lElbow: [0.33, 0.45], rElbow: [0.71, 0.45], lWrist: [0.24, 0.57], rWrist: [0.80, 0.57],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.36, 0.70], rKnee: [0.66, 0.69],
    lAnkle: [0.30, 0.87], rAnkle: [0.70, 0.87], lFoot: [0.26, 0.89], rFoot: [0.75, 0.89],
  },
  surya: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  vettu: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  kumbam: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.64, 0.42], lWrist: [0.40, 0.52], rWrist: [0.62, 0.52],
    lHip: [0.45, 0.50], rHip: [0.55, 0.50], lKnee: [0.42, 0.68], rKnee: [0.59, 0.68],
    lAnkle: [0.42, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  mayil: {
    nose: [0.56, 0.20], lShoulder: [0.44, 0.30], rShoulder: [0.60, 0.30],
    lElbow: [0.34, 0.45], rElbow: [0.70, 0.45], lWrist: [0.26, 0.57], rWrist: [0.78, 0.57],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.37, 0.70], rKnee: [0.65, 0.69],
    lAnkle: [0.31, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.27, 0.89], rFoot: [0.74, 0.89],
  },
  aagey: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  peechy: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  chaunk: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.64, 0.42], lWrist: [0.40, 0.52], rWrist: [0.62, 0.52],
    lHip: [0.45, 0.50], rHip: [0.55, 0.50], lKnee: [0.42, 0.68], rKnee: [0.59, 0.68],
    lAnkle: [0.42, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  veer: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.43], rElbow: [0.66, 0.43], lWrist: [0.34, 0.56], rWrist: [0.71, 0.56],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  squat: {
    nose: [0.57, 0.19], lShoulder: [0.45, 0.29], rShoulder: [0.61, 0.29],
    lElbow: [0.40, 0.44], rElbow: [0.66, 0.44], lWrist: [0.44, 0.53], rWrist: [0.62, 0.53],
    lHip: [0.44, 0.51], rHip: [0.56, 0.51], lKnee: [0.42, 0.69], rKnee: [0.59, 0.69],
    lAnkle: [0.43, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  rdl: {
    nose: [0.52, 0.19], lShoulder: [0.44, 0.29], rShoulder: [0.55, 0.29],
    lElbow: [0.45, 0.44], rElbow: [0.56, 0.44], lWrist: [0.50, 0.54], rWrist: [0.61, 0.54],
    lHip: [0.44, 0.52], rHip: [0.52, 0.52], lKnee: [0.36, 0.70], rKnee: [0.62, 0.70],
    lAnkle: [0.38, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.43, 0.89], rFoot: [0.64, 0.89],
  },
  plank: {
    nose: [0.58, 0.20], lShoulder: [0.46, 0.30], rShoulder: [0.62, 0.30],
    lElbow: [0.39, 0.44], rElbow: [0.69, 0.44], lWrist: [0.34, 0.56], rWrist: [0.74, 0.56],
    lHip: [0.42, 0.54], rHip: [0.56, 0.54], lKnee: [0.33, 0.70], rKnee: [0.65, 0.70],
    lAnkle: [0.35, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.31, 0.89], rFoot: [0.67, 0.89],
  },
  lunge: {
    nose: [0.57, 0.20], lShoulder: [0.46, 0.30], rShoulder: [0.59, 0.30],
    lElbow: [0.41, 0.45], rElbow: [0.65, 0.45], lWrist: [0.39, 0.58], rWrist: [0.68, 0.58],
    lHip: [0.45, 0.52], rHip: [0.54, 0.52], lKnee: [0.39, 0.70], rKnee: [0.61, 0.70],
    lAnkle: [0.35, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.32, 0.89], rFoot: [0.68, 0.89],
  },
  fence: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.38, 0.44], rElbow: [0.64, 0.44], lWrist: [0.35, 0.59], rWrist: [0.67, 0.59],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.43, 0.87], rAnkle: [0.57, 0.87], lFoot: [0.39, 0.89], rFoot: [0.61, 0.89],
  },
  shield: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.37, 0.45], rElbow: [0.65, 0.45], lWrist: [0.31, 0.58], rWrist: [0.71, 0.58],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.43, 0.87], rAnkle: [0.57, 0.87], lFoot: [0.39, 0.89], rFoot: [0.61, 0.89],
  },
  knee_base: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.38, 0.45], rElbow: [0.64, 0.45], lWrist: [0.34, 0.59], rWrist: [0.68, 0.59],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.39, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.35, 0.89], rFoot: [0.66, 0.89],
  },
  escape_base: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.64, 0.44], lWrist: [0.34, 0.58], rWrist: [0.68, 0.58],
    lHip: [0.45, 0.50], rHip: [0.55, 0.50], lKnee: [0.43, 0.68], rKnee: [0.58, 0.68],
    lAnkle: [0.43, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  mayura: {
    nose: [0.56, 0.20], lShoulder: [0.44, 0.30], rShoulder: [0.60, 0.30],
    lElbow: [0.34, 0.45], rElbow: [0.70, 0.45], lWrist: [0.26, 0.57], rWrist: [0.78, 0.57],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.37, 0.70], rKnee: [0.65, 0.69],
    lAnkle: [0.31, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.27, 0.89], rFoot: [0.74, 0.89],
  },
  sarpa: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  marjara: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  matsya: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  kili_nilai: {
    nose: [0.56, 0.20], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.37, 0.45], rElbow: [0.65, 0.45], lWrist: [0.33, 0.59], rWrist: [0.69, 0.59],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.42, 0.70], rKnee: [0.59, 0.70],
    lAnkle: [0.42, 0.87], rAnkle: [0.59, 0.87], lFoot: [0.38, 0.89], rFoot: [0.63, 0.89],
  },
  puli: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  aamai: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.64, 0.44], lWrist: [0.34, 0.58], rWrist: [0.68, 0.58],
    lHip: [0.45, 0.50], rHip: [0.55, 0.50], lKnee: [0.43, 0.68], rKnee: [0.58, 0.68],
    lAnkle: [0.43, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  naagam: {
    nose: [0.56, 0.20], lShoulder: [0.44, 0.30], rShoulder: [0.60, 0.30],
    lElbow: [0.36, 0.45], rElbow: [0.68, 0.45], lWrist: [0.30, 0.58], rWrist: [0.74, 0.58],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.37, 0.70], rKnee: [0.65, 0.69],
    lAnkle: [0.31, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.27, 0.89], rFoot: [0.74, 0.89],
  },
  sajja: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  khabba: {
    nose: [0.55, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.59, 0.28],
    lElbow: [0.38, 0.44], rElbow: [0.66, 0.44], lWrist: [0.34, 0.57], rWrist: [0.70, 0.57],
    lHip: [0.44, 0.50], rHip: [0.56, 0.50], lKnee: [0.41, 0.69], rKnee: [0.60, 0.69],
    lAnkle: [0.40, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.36, 0.89], rFoot: [0.66, 0.89],
  },
  dhaal: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.37, 0.45], rElbow: [0.65, 0.45], lWrist: [0.31, 0.58], rWrist: [0.71, 0.58],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.43, 0.87], rAnkle: [0.57, 0.87], lFoot: [0.39, 0.89], rFoot: [0.61, 0.89],
  },
  chakkar: {
    nose: [0.56, 0.20], lShoulder: [0.44, 0.30], rShoulder: [0.60, 0.30],
    lElbow: [0.34, 0.45], rElbow: [0.70, 0.45], lWrist: [0.26, 0.57], rWrist: [0.78, 0.57],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.37, 0.70], rKnee: [0.65, 0.69],
    lAnkle: [0.31, 0.87], rAnkle: [0.69, 0.87], lFoot: [0.27, 0.89], rFoot: [0.74, 0.89],
  },
  sumo: {
    nose: [0.57, 0.19], lShoulder: [0.45, 0.29], rShoulder: [0.61, 0.29],
    lElbow: [0.40, 0.44], rElbow: [0.66, 0.44], lWrist: [0.44, 0.53], rWrist: [0.62, 0.53],
    lHip: [0.44, 0.51], rHip: [0.56, 0.51], lKnee: [0.42, 0.69], rKnee: [0.59, 0.69],
    lAnkle: [0.43, 0.87], rAnkle: [0.58, 0.87], lFoot: [0.39, 0.89], rFoot: [0.62, 0.89],
  },
  ohp: {
    nose: [0.61, 0.21], lShoulder: [0.48, 0.31], rShoulder: [0.62, 0.31],
    lElbow: [0.35, 0.39], rElbow: [0.75, 0.39], lWrist: [0.43, 0.49], rWrist: [0.67, 0.49],
    lHip: [0.42, 0.54], rHip: [0.54, 0.54], lKnee: [0.39, 0.70], rKnee: [0.61, 0.70],
    lAnkle: [0.36, 0.87], rAnkle: [0.65, 0.87], lFoot: [0.32, 0.89], rFoot: [0.70, 0.89],
  },
  lat_lunge: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  w_raise: {
    nose: [0.56, 0.20], lShoulder: [0.43, 0.30], rShoulder: [0.59, 0.30],
    lElbow: [0.36, 0.45], rElbow: [0.66, 0.45], lWrist: [0.30, 0.58], rWrist: [0.72, 0.58],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.39, 0.70], rKnee: [0.61, 0.70],
    lAnkle: [0.38, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.34, 0.89], rFoot: [0.68, 0.89],
  },
  wrist_break: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.37, 0.45], rElbow: [0.65, 0.45], lWrist: [0.31, 0.58], rWrist: [0.71, 0.58],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.43, 0.87], rAnkle: [0.57, 0.87], lFoot: [0.39, 0.89], rFoot: [0.61, 0.89],
  },
  shove_stop: {
    nose: [0.52, 0.18], lShoulder: [0.43, 0.28], rShoulder: [0.55, 0.28],
    lElbow: [0.38, 0.42], rElbow: [0.66, 0.40], lWrist: [0.35, 0.52], rWrist: [0.70, 0.25],
    lHip: [0.45, 0.50], rHip: [0.53, 0.50], lKnee: [0.39, 0.68], rKnee: [0.61, 0.68],
    lAnkle: [0.36, 0.87], rAnkle: [0.63, 0.87], lFoot: [0.33, 0.89], rFoot: [0.68, 0.89],
  },
  pivot_step: {
    nose: [0.56, 0.19], lShoulder: [0.43, 0.29], rShoulder: [0.59, 0.29],
    lElbow: [0.38, 0.44], rElbow: [0.64, 0.44], lWrist: [0.35, 0.59], rWrist: [0.67, 0.59],
    lHip: [0.44, 0.52], rHip: [0.56, 0.52], lKnee: [0.43, 0.70], rKnee: [0.57, 0.70],
    lAnkle: [0.43, 0.87], rAnkle: [0.57, 0.87], lFoot: [0.39, 0.89], rFoot: [0.61, 0.89],
  },
  seated_guard: {
    nose: [0.56, 0.20], lShoulder: [0.43, 0.30], rShoulder: [0.59, 0.30],
    lElbow: [0.36, 0.45], rElbow: [0.66, 0.45], lWrist: [0.30, 0.58], rWrist: [0.72, 0.58],
    lHip: [0.45, 0.53], rHip: [0.55, 0.53], lKnee: [0.40, 0.70], rKnee: [0.60, 0.70],
    lAnkle: [0.38, 0.87], rAnkle: [0.62, 0.87], lFoot: [0.34, 0.89], rFoot: [0.66, 0.89],
  },
};

function lerpPoint(a: Point2, b: Point2, t: number, swayX: number, swayY: number): Point2 {
  return [lerp(a[0], b[0], t) + swayX, lerp(a[1], b[1], t) + swayY];
}

export function generateDemoPose(
  stanceId: StanceId,
  timeSec: number,
  imperfection: number,
): NormalizedLandmark[] {
  const target = TARGET_SHAPES[stanceId];
  const err = ERROR_SHAPES[stanceId];
  const breath = Math.sin(timeSec * 1.9) * 0.004;
  const micro = Math.cos(timeSec * 1.15) * 0.0022;

  const lm = createEmptyLandmarks();
  setPt(lm, LM.NOSE, lerpPoint(target.nose, err.nose, imperfection, micro, breath * 1.1));
  setPt(lm, LM.LEFT_EAR, lerpPoint([target.nose[0] - 0.03, target.nose[1]], [err.nose[0] - 0.03, err.nose[1]], imperfection, micro, breath));
  setPt(lm, LM.RIGHT_EAR, lerpPoint([target.nose[0] + 0.03, target.nose[1]], [err.nose[0] + 0.03, err.nose[1]], imperfection, micro, breath));

  setPt(lm, LM.LEFT_SHOULDER, lerpPoint(target.lShoulder, err.lShoulder, imperfection, micro * 0.8, breath));
  setPt(lm, LM.RIGHT_SHOULDER, lerpPoint(target.rShoulder, err.rShoulder, imperfection, micro * 0.8, breath));
  setPt(lm, LM.LEFT_ELBOW, lerpPoint(target.lElbow, err.lElbow, imperfection, micro * 0.9, breath * 0.8));
  setPt(lm, LM.RIGHT_ELBOW, lerpPoint(target.rElbow, err.rElbow, imperfection, micro * 0.9, breath * 0.8));
  setPt(lm, LM.LEFT_WRIST, lerpPoint(target.lWrist, err.lWrist, imperfection, micro, breath * 0.6));
  setPt(lm, LM.RIGHT_WRIST, lerpPoint(target.rWrist, err.rWrist, imperfection, micro, breath * 0.6));

  setPt(lm, LM.LEFT_HIP, lerpPoint(target.lHip, err.lHip, imperfection, micro * 0.4, breath * 0.4));
  setPt(lm, LM.RIGHT_HIP, lerpPoint(target.rHip, err.rHip, imperfection, micro * 0.4, breath * 0.4));
  setPt(lm, LM.LEFT_KNEE, lerpPoint(target.lKnee, err.lKnee, imperfection, micro * 0.2, breath * 0.15));
  setPt(lm, LM.RIGHT_KNEE, lerpPoint(target.rKnee, err.rKnee, imperfection, micro * 0.2, breath * 0.15));

  setPt(lm, LM.LEFT_ANKLE, lerpPoint(target.lAnkle, err.lAnkle, imperfection, 0, 0));
  setPt(lm, LM.RIGHT_ANKLE, lerpPoint(target.rAnkle, err.rAnkle, imperfection, 0, 0));
  setPt(lm, LM.LEFT_HEEL, lerpPoint(target.lAnkle, err.lAnkle, imperfection, 0, 0.01));
  setPt(lm, LM.RIGHT_HEEL, lerpPoint(target.rAnkle, err.rAnkle, imperfection, 0, 0.01));
  setPt(lm, LM.LEFT_FOOT_INDEX, lerpPoint(target.lFoot, err.lFoot, imperfection, 0, 0));
  setPt(lm, LM.RIGHT_FOOT_INDEX, lerpPoint(target.rFoot, err.rFoot, imperfection, 0, 0));

  return lm;
}
