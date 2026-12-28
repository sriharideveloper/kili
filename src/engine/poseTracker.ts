import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { NormalizedLandmark } from '../types';

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let singleton: PoseLandmarker | null = null;
let loadingPromise: Promise<PoseLandmarker> | null = null;

export async function loadPoseLandmarker(
  onStatus?: (message: string) => void,
): Promise<PoseLandmarker> {
  if (singleton) return singleton;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    onStatus?.('Loading vision runtime…');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onStatus?.('Preparing Pose Lite model…');
    try {
      singleton = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    } catch {
      onStatus?.('Switching to CPU tracking…');
      singleton = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    }

    return singleton;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

export interface DetectedPoseFrame {
  landmarks: NormalizedLandmark[];
  worldLandmarks: NormalizedLandmark[] | null;
}

export function detectPoseFrame(
  landmarker: PoseLandmarker,
  video: HTMLVideoElement,
  timestampMs: number,
): DetectedPoseFrame | null {
  const result = landmarker.detectForVideo(video, timestampMs);
  const pose = result.landmarks?.[0];
  if (!pose) return null;
  const world = result.worldLandmarks?.[0];
  return {
    landmarks: pose as NormalizedLandmark[],
    worldLandmarks: world ? (world as NormalizedLandmark[]) : null,
  };
}
