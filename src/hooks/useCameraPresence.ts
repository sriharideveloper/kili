import { useCallback, useEffect, useRef, useState } from 'react';

export type PresenceState = 'off' | 'present' | 'moved' | 'away';

/**
 * Opt-in, ultra-token-efficient webcam presence hook for body-doubling.
 * - OFF by default (privacy first).
 * - Uses a tiny 24x18 local canvas luminance diff every 2s -> ZERO API calls / ZERO tokens while idle!
 * - Only captures a compact 512px JPEG (~12 KB) on demand when the user asks a visual question.
 */
export function useCameraPresence() {
  const [enabled, setEnabled] = useState(false);
  const [presence, setPresence] = useState<PresenceState>('off');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prevFpRef = useRef<Uint8Array | null>(null);
  const staticCountRef = useRef(0);

  const stop = useCallback(() => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setStream(null);
    setEnabled(false);
    setPresence('off');
    prevFpRef.current = null;
    staticCountRef.current = 0;
  }, [stream]);

  const toggle = useCallback(async () => {
    if (enabled) {
      stop();
      return;
    }
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera unavailable in this browser.');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false,
      });
      setStream(s);
      setEnabled(true);
      setPresence('present');
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        setStream(null);
        setEnabled(false);
        setPresence('off');
      });
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        void videoRef.current.play().catch(() => {});
      }
    } catch {
      setError('Camera permission skipped.');
      setEnabled(false);
      setPresence('off');
    }
  }, [enabled, stop]);

  // Attach stream whenever video ref mounts
  useEffect(() => {
    if (videoRef.current && stream && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }
  }, [stream, enabled]);

  // Zero-token local motion check (runs purely on a 24x18 canvas)
  useEffect(() => {
    if (!enabled || !stream) return;
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 18;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) return;
      ctx.drawImage(v, 0, 0, 24, 18);
      const data = ctx.getImageData(0, 0, 24, 18).data;
      const fp = new Uint8Array(24 * 18);
      for (let i = 0; i < fp.length; i++) {
        fp[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
      }
      if (prevFpRef.current) {
        let diff = 0;
        for (let i = 0; i < fp.length; i++) diff += Math.abs(fp[i] - prevFpRef.current[i]);
        const avg = diff / fp.length;
        if (avg < 1.2) {
          staticCountRef.current += 1;
          setPresence(staticCountRef.current >= 12 ? 'away' : 'present');
        } else if (avg > 10) {
          staticCountRef.current = 0;
          setPresence('moved');
        } else {
          staticCountRef.current = 0;
          setPresence('present');
        }
      }
      prevFpRef.current = fp;
    }, 2000);
    return () => window.clearInterval(id);
  }, [enabled, stream]);

  useEffect(() => () => {
    stream?.getTracks().forEach((t) => t.stop());
  }, [stream]);

  // Compact 512px JPEG (~12 KB) to cut vision token usage by ~65%!
  const captureSnapshot = useCallback((): string | null => {
    const v = videoRef.current;
    if (!enabled || !stream || !v || v.readyState < 2 || !v.videoWidth) return null;
    const w = 512;
    const h = Math.max(240, Math.round((v.videoHeight / v.videoWidth) * w));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.58).split(',')[1] || null;
  }, [enabled, stream]);

  return { enabled, stream, presence, error, videoRef, toggle, stop, captureSnapshot };
}
