import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeScreenWithClef, type ScreenVerdict } from '../services/sarvam';

interface UseScreenWatchOptions {
  enabled: boolean;
  task: string;
  currentStep: string;
  useServer: boolean;
  onVerdict: (verdict: ScreenVerdict) => void;
}

/**
 * Smart, zero-waste Screen Watcher powered by Sarvam Clef (27B multimodal Decisions API).
 * - Uses getDisplayMedia once.
 * - Samples a single tiny 640px JPEG snapshot every ~9s.
 * - Runs a local 32x18 luminance pixel-diff gate first so unchanged screens trigger ZERO API calls!
 */
export function useScreenWatch({
  enabled,
  task,
  currentStep,
  useServer,
  onVerdict,
}: UseScreenWatchOptions) {
  const [sharing, setSharing] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<ScreenVerdict | null>(null);
  const [checking, setChecking] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastFingerprintRef = useRef<Uint8Array | null>(null);
  const taskRef = useRef(task);
  const stepRef = useRef(currentStep);
  const useServerRef = useRef(useServer);
  const onVerdictRef = useRef(onVerdict);
  const inFlightRef = useRef(false);

  taskRef.current = task;
  stepRef.current = currentStep;
  useServerRef.current = useServer;
  onVerdictRef.current = onVerdict;

  const stopShare = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lastFingerprintRef.current = null;
    setSharing(false);
    setChecking(false);
  }, []);

  const inspectNow = useCallback(async (force = false) => {
    const video = videoRef.current;
    if (!video || !streamRef.current || video.readyState < 2 || inFlightRef.current) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw === 0 || vh === 0) return;

    // 1. Cheap local 32x18 luminance fingerprint diff (skips API call if nothing moved!)
    const fpCanvas = document.createElement('canvas');
    fpCanvas.width = 32;
    fpCanvas.height = 18;
    const fpCtx = fpCanvas.getContext('2d');
    if (!fpCtx) return;
    fpCtx.drawImage(video, 0, 0, 32, 18);
    const data = fpCtx.getImageData(0, 0, 32, 18).data;
    const fp = new Uint8Array(32 * 18);
    for (let i = 0; i < fp.length; i++) {
      fp[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
    }

    if (!force && lastFingerprintRef.current) {
      let diffSum = 0;
      for (let i = 0; i < fp.length; i++) {
        diffSum += Math.abs(fp[i] - lastFingerprintRef.current[i]);
      }
      const avgDiff = diffSum / fp.length;
      if (avgDiff < 7) return; // Screen barely changed -> save API call!
    }
    lastFingerprintRef.current = fp;

    // 2. Capture one crisp downscaled JPEG (~18 KB) for Sarvam Clef
    const targetW = 640;
    const targetH = Math.max(240, Math.round((vh / vw) * targetW));
    const snap = document.createElement('canvas');
    snap.width = targetW;
    snap.height = targetH;
    const sCtx = snap.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(video, 0, 0, targetW, targetH);
    const base64 = snap.toDataURL('image/jpeg', 0.68).split(',')[1] || '';
    if (!base64) return;

    inFlightRef.current = true;
    setChecking(true);
    try {
      const res = await analyzeScreenWithClef({
        imageBase64: base64,
        task: taskRef.current,
        currentStep: stepRef.current,
        useServer: useServerRef.current,
      });
      if (res) {
        setVerdict(res);
        onVerdictRef.current(res);
      }
    } finally {
      inFlightRef.current = false;
      setChecking(false);
    }
  }, []);

  const startShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing is not supported in this browser.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: 2 } },
        audio: false,
      });
      streamRef.current = stream;

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      videoRef.current = video;

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopShare();
      });

      setSharing(true);
      // Run first inspection quickly so user gets immediate feedback!
      window.setTimeout(() => void inspectNow(true), 900);
      return true;
    } catch {
      setScreenError('Screen share skipped.');
      return false;
    }
  }, [inspectNow, stopShare]);

  useEffect(() => {
    if (!enabled && sharing) {
      stopShare();
    }
  }, [enabled, sharing, stopShare]);

  useEffect(() => {
    if (!sharing) return;
    const id = window.setInterval(() => {
      void inspectNow(false);
    }, 9500);
    return () => window.clearInterval(id);
  }, [sharing, inspectNow]);

  useEffect(() => stopShare, [stopShare]);

  return { sharing, checking, verdict, screenError, startShare, stopShare, inspectNow };
}
