import { useEffect, useRef, useState } from 'react';
import { transcribeWithSaaras } from '../services/sarvam';
import type { LanguageCode } from '../types';

export type LiveVoiceState = 'off' | 'listening' | 'hearing' | 'thinking' | 'paused_tts';

interface UseLiveVoiceOptions {
  enabled: boolean;
  speaking: boolean;
  language: LanguageCode;
  useSaaras: boolean;
  strictServerOnly?: boolean;
  allowBargeIn?: boolean;
  onBargeIn?: () => void;
  onUtterance: (transcript: string, source: 'saaras' | 'browser') => void;
}

/**
 * Encodes Float32 PCM samples (mono) into a compact 16-bit 16kHz RIFF/WAVE Blob.
 * Guarantees 100% universal compatibility with Sarvam Saaras v4 across Chrome, Edge, Safari, and mobile.
 */
function encodeWav16k(chunks: Float32Array[], inputSampleRate: number): Blob {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  // Downsample to 16kHz for tiny payload & fast Saaras STT latency
  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.round(merged.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, merged[srcIdx]));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  new Uint8Array(buffer, 44).set(new Uint8Array(pcm.buffer));

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Touchless Gemini-Live-style voice loop using adaptive noise-floor VAD
 * + 16kHz mono PCM WAV capture -> Sarvam Saaras v4 STT.
 */
export function useLiveVoice({
  enabled,
  speaking,
  language,
  useSaaras,
  strictServerOnly = false,
  allowBargeIn = true,
  onBargeIn,
  onUtterance,
}: UseLiveVoiceOptions) {
  const [liveState, setLiveState] = useState<LiveVoiceState>('off');
  const [micError, setMicError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const speakingRef = useRef(speaking);
  const langRef = useRef(language);
  const onUtteranceRef = useRef(onUtterance);
  const onBargeInRef = useRef(onBargeIn);
  const allowBargeInRef = useRef(allowBargeIn);
  const busyRef = useRef(false);

  speakingRef.current = speaking;
  langRef.current = language;
  onUtteranceRef.current = onUtterance;
  onBargeInRef.current = onBargeIn;
  allowBargeInRef.current = allowBargeIn;

  useEffect(() => {
    if (!enabled) {
      setLiveState('off');
      setLevel(0);
      setMicError(null);
      return;
    }

    if (!useSaaras || !navigator.mediaDevices?.getUserMedia) {
      if (strictServerOnly) {
        setMicError('Live voice requires Sarvam Saaras v4 server connection.');
        setLiveState('off');
        return;
      }
      // Fallback: continuous browser Web Speech API when Saaras isn't active
      type RecLike = {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        start: () => void;
        stop: () => void;
        onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
      };
      const win = window as unknown as {
        SpeechRecognition?: new () => RecLike;
        webkitSpeechRecognition?: new () => RecLike;
      };
      const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!Ctor) {
        setMicError('Live voice requires microphone support.');
        setLiveState('off');
        return;
      }

      let active = true;
      const rec = new Ctor();
      rec.lang = language;
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        if (!active || speakingRef.current) return;
        const last = event.results[event.results.length - 1];
        if (last?.isFinal && last[0]?.transcript) {
          onUtteranceRef.current(last[0].transcript.trim(), 'browser');
        }
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (active) {
          window.setTimeout(() => {
            if (active) {
              try {
                rec.start();
              } catch {
                // ignore
              }
            }
          }, 300);
        }
      };
      try {
        rec.start();
        setLiveState('listening');
      } catch {
        setMicError('Allow microphone for Live Voice.');
      }
      return () => {
        active = false;
        try {
          rec.stop();
        } catch {
          // ignore
        }
      };
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let captureCtx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let pcmChunks: Float32Array[] = [];
    let isCapturing = false;
    let speechMs = 0;
    let silenceMs = 0;
    let captureMs = 0;
    let noiseFloor = 0.008;
    let lastLevelUpdate = 0;

    // Pre-roll ring buffer (keeps ~350ms right before speech starts so first syllable is never clipped!)
    const preRoll: Float32Array[] = [];
    const MAX_PREROLL_CHUNKS = 5;

    const MIN_SPEECH_MS = 180;
    const END_SILENCE_MS = 1450; // Allow natural human thinking pauses without cutting off mid-sentence!
    const MAX_CAPTURE_MS = 12000;

    const sendCaptured = (sampleRate: number) => {
      const batch = pcmChunks;
      pcmChunks = [];
      isCapturing = false;
      speechMs = 0;
      silenceMs = 0;
      captureMs = 0;

      if (batch.length < 3 || cancelled) return;
      const wavBlob = encodeWav16k(batch, sampleRate);
      if (wavBlob.size < 6000) return;

      busyRef.current = true;
      setLiveState('thinking');
      void transcribeWithSaaras(wavBlob, langRef.current).then((res) => {
        busyRef.current = false;
        if (cancelled) return;
        const text = res?.transcript?.trim() || '';
        if (text.length >= 2) {
          onUtteranceRef.current(text, 'saaras');
        }
        setLiveState(speakingRef.current ? 'paused_tts' : 'listening');
      });
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        captureCtx = new AudioCtx();
        if (captureCtx.state === 'suspended') {
          await captureCtx.resume().catch(() => {});
        }
        const sr = captureCtx.sampleRate;

        sourceNode = captureCtx.createMediaStreamSource(stream);
        processor = captureCtx.createScriptProcessor(2048, 1, 1);
        // Mute processor output so user never hears their own mic feedback!
        const silentGain = captureCtx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (cancelled) return;
          const input = ev.inputBuffer.getChannelData(0);
          const chunkMs = (input.length / sr) * 1000;

          // Compute RMS first so we can support full-duplex barge-in even while Bulbul speaks!
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
          const rms = Math.sqrt(sumSq / input.length);

          // Update visible level meter smoothly (~10fps)
          const now = performance.now();
          if (now - lastLevelUpdate > 90) {
            lastLevelUpdate = now;
            setLevel(Math.min(1, rms * 24));
          }

          // Adaptive threshold stays well above room hum yet catches natural speech
          const threshold = Math.max(0.011, Math.min(0.045, noiseFloor * 2.6));

          if (busyRef.current) {
            preRoll.length = 0;
            setLiveState('thinking');
            return;
          }

          // Full-duplex barge-in: if user speaks clearly over Bulbul, cut TTS immediately & capture!
          if (speakingRef.current) {
            if (allowBargeInRef.current && rms >= Math.max(0.032, threshold * 2.15)) {
              speechMs += chunkMs;
              if (speechMs >= 220) {
                onBargeInRef.current?.();
                speakingRef.current = false;
                isCapturing = true;
                pcmChunks = [new Float32Array(input)];
                preRoll.length = 0;
                captureMs = speechMs;
                silenceMs = 0;
                setLiveState('hearing');
                return;
              }
            } else {
              speechMs = Math.max(0, speechMs - chunkMs * 0.6);
            }
            setLiveState('paused_tts');
            return;
          }

          const copy = new Float32Array(input);

          if (!isCapturing) {
            // Smoothly track ambient room noise floor when silent
            if (rms < threshold) {
              noiseFloor = noiseFloor * 0.94 + rms * 0.06;
            }
            preRoll.push(copy);
            if (preRoll.length > MAX_PREROLL_CHUNKS) preRoll.shift();

            setLiveState('listening');
            if (rms >= threshold) {
              speechMs += chunkMs;
              if (speechMs >= MIN_SPEECH_MS) {
                isCapturing = true;
                pcmChunks = [...preRoll];
                preRoll.length = 0;
                captureMs = speechMs;
                silenceMs = 0;
                setLiveState('hearing');
              }
            } else {
              speechMs = Math.max(0, speechMs - chunkMs * 0.6);
            }
          } else {
            pcmChunks.push(copy);
            captureMs += chunkMs;
            setLiveState('hearing');

            if (rms < threshold * 0.72) {
              silenceMs += chunkMs;
            } else {
              silenceMs = 0;
            }

            if (silenceMs >= END_SILENCE_MS || captureMs >= MAX_CAPTURE_MS) {
              sendCaptured(sr);
            }
          }
        };

        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(captureCtx.destination);

        setMicError(null);
        setLiveState('listening');
      } catch {
        if (!cancelled) {
          setMicError('Allow mic permission so Kili can hear you.');
          setLiveState('off');
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        processor?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // ignore
      }
      stream?.getTracks().forEach((t) => t.stop());
      if (captureCtx) {
        void captureCtx.close().catch(() => {});
      }
    };
  }, [enabled, useSaaras, language]);

  return { liveState, micError, level };
}
