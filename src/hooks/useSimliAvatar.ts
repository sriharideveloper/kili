import { useCallback, useEffect, useRef, useState } from 'react';
import { LogLevel, SimliClient } from 'simli-client';
import type { CoachGender } from '../data/coachProfiles';
import { getSessionSimliKey } from '../services/simliConfig';

export type SimliStatus = 'idle' | 'connecting' | 'live' | 'error';

/**
 * Converts Sarvam Bulbul v3 audio bytes (24 kHz WAV) into 16 kHz mono Int16 PCM bytes
 * required by Simli's real-time lip-sync WebRTC engine.
 */
async function wavBytesToPcm16k(wavBytes: Uint8Array): Promise<Uint8Array> {
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new Ctor();
  try {
    const decoded = await decodeCtx.decodeAudioData(wavBytes.slice(0).buffer);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const channel = rendered.getChannelData(0);
    const pcm16 = new Int16Array(channel.length);
    for (let i = 0; i < channel.length; i++) {
      const s = Math.max(-1, Math.min(1, channel[i]));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return new Uint8Array(pcm16.buffer);
  } finally {
    void decodeCtx.close().catch(() => {});
  }
}

interface UseSimliAvatarOptions {
  gender: CoachGender;
  faceId: string;
  muted: boolean;
  onSpeakingChange?: (speaking: boolean) => void;
}

export function useSimliAvatar({ gender, faceId, muted, onSpeakingChange }: UseSimliAvatarOptions) {
  const [status, setStatus] = useState<SimliStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [activeFaceId, setActiveFaceId] = useState<string | null>(null);

  const clientRef = useRef<SimliClient | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const onSpeakingRef = useRef(onSpeakingChange);
  const statusRef = useRef<SimliStatus>('idle');
  onSpeakingRef.current = onSpeakingChange;
  statusRef.current = status;

  // Keep Simli's WebRTC audio mute in sync with topbar Mute toggle
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.muted = muted;
    }
  }, [muted]);

  const stop = useCallback(async () => {
    const client = clientRef.current;
    clientRef.current = null;
    if (client) {
      try {
        await client.stop();
      } catch {
        // ignore stop errors
      }
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
    }
    setMediaStream(null);
    setActiveFaceId(null);
    setStatus('idle');
    setError(null);
    onSpeakingRef.current?.(false);
  }, []);

  const connect = useCallback(async () => {
    await stop();
    setStatus('connecting');
    setError(null);

    try {
      // Create dedicated hidden media elements bound to Simli's WebRTC stream
      if (!videoElRef.current) {
        const v = document.createElement('video');
        v.autoplay = true;
        v.playsInline = true;
        v.muted = true; // Video element muted; audio routes cleanly via audioElRef
        videoElRef.current = v;
      }
      if (!audioElRef.current) {
        const a = document.createElement('audio');
        a.autoplay = true;
        a.muted = muted;
        audioElRef.current = a;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const sessionKey = getSessionSimliKey();
      if (sessionKey) headers['x-simli-key'] = sessionKey;

      const res = await fetch('/api/simli-token', {
        method: 'POST',
        headers,
        body: JSON.stringify({ gender, faceId: faceId || undefined }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        session_token?: string;
        faceId?: string;
        error?: string;
      };

      if (!res.ok || !data.session_token) {
        throw new Error(data.error || `Simli token request failed (${res.status})`);
      }

      const client = new SimliClient(
        data.session_token,
        videoElRef.current,
        audioElRef.current,
        null,
        LogLevel.ERROR,
        'livekit',
      );
      clientRef.current = client;

      client.on('start', () => {
        setStatus('live');
        setActiveFaceId(data.faceId || faceId || null);
        // Expose live WebRTC MediaStream so both main Avatar HUD & Document PiP share 1 stream!
        const srcObj = videoElRef.current?.srcObject;
        if (srcObj instanceof MediaStream) {
          setMediaStream(srcObj);
        } else {
          // LiveKit sometimes attaches stream slightly after 'start'
          window.setTimeout(() => {
            const late = videoElRef.current?.srcObject;
            if (late instanceof MediaStream) setMediaStream(late);
          }, 250);
        }
        void audioElRef.current?.play().catch(() => {});
        void videoElRef.current?.play().catch(() => {});
      });

      client.on('speaking', () => {
        onSpeakingRef.current?.(true);
      });

      client.on('silent', () => {
        onSpeakingRef.current?.(false);
      });

      client.on('stop', () => {
        setMediaStream(null);
        setStatus('idle');
        onSpeakingRef.current?.(false);
      });

      client.on('error', (detail) => {
        setError(detail || 'Simli connection error');
        setStatus('error');
        onSpeakingRef.current?.(false);
      });

      client.on('startup_error', (detail) => {
        setError(detail || 'Simli failed to start');
        setStatus('error');
        onSpeakingRef.current?.(false);
      });

      await client.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Simli lip-sync');
      setStatus('error');
      clientRef.current = null;
    }
  }, [gender, faceId, muted, stop]);

  const sendWavBytes = useCallback(async (wavBytes: Uint8Array): Promise<boolean> => {
    const client = clientRef.current;
    if (!client || statusRef.current !== 'live') return false;
    try {
      const pcm = await wavBytesToPcm16k(wavBytes);
      // Stream in clean 6000-byte (3000-sample / 187.5ms) PCM16 chunks for ultra-low lip-sync latency
      const CHUNK = 6000;
      for (let i = 0; i < pcm.length; i += CHUNK) {
        client.sendAudioData(pcm.subarray(i, Math.min(pcm.length, i + CHUNK)));
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const clearSpeech = useCallback(() => {
    try {
      clientRef.current?.ClearBuffer();
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    return () => {
      void stop();
    };
  }, [stop]);

  return {
    status,
    error,
    mediaStream,
    activeFaceId,
    isLive: status === 'live' && Boolean(mediaStream),
    connect,
    stop,
    sendWavBytes,
    clearSpeech,
  };
}
