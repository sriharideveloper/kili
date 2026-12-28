import { useEffect, useRef, useState } from 'react';
import { readImageAsCompactJpeg } from '../services/business';
import {
  fetchWhatsAppStatus,
  sendWhatsAppBridge,
  type DbState,
} from '../services/dbClient';
import { unlockVoiceAudio } from '../services/sarvam';
import type { LanguageCode } from '../types';
import { ArrowRightIcon, MicIcon } from './Icons';
import { InfoTip } from './InfoTip';

interface WhatsAppViewProps {
  db: DbState | null;
  language: LanguageCode;
  onRefresh: () => Promise<void>;
  onSpeak: (text: string) => void;
}

const QUICK_WA = [
  'Sold 6 cold brews ₹1,200 cash',
  'Milk waste ₹450 today',
  'Zenith paid ₹1,85,000',
  'How is my shop today?',
];

export function WhatsAppView({ db, language, onRefresh, onSpeak }: WhatsAppViewProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [lastMode, setLastMode] = useState<string | null>(null);
  const [waStatus, setWaStatus] = useState<{ webhookPath: string; metaConfigured: boolean }>({
    webhookPath: '/api/whatsapp/webhook',
    metaConfigured: false,
  });

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const messages = db?.whatsappMessages || [];

  useEffect(() => {
    void fetchWhatsAppStatus().then(setWaStatus);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const sendPayload = async (payload: { text?: string; audioBase64?: string; audioMime?: string; imageBase64?: string }) => {
    if (sending) return;
    unlockVoiceAudio();
    setSending(true);
    const out = await sendWhatsAppBridge({ ...payload, language });
    setLastMode(out.mode || null);
    await onRefresh();
    setSending(false);
    if (out.ok && out.reply) {
      onSpeak(out.reply.replace(/[✅⚠️📄📊👉⚡]/g, '').slice(0, 220));
    }
  };

  const toggleVoiceNote = async () => {
    if (recording && mediaRef.current) {
      mediaRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const b64 = String(reader.result || '');
          void sendPayload({ audioBase64: b64, audioMime: blob.type });
        };
        reader.readAsDataURL(blob);
      };
      mediaRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      // mic denied
    }
  };

  const handlePhotoDoc = async (file?: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const jpeg = await readImageAsCompactJpeg(file);
    await sendPayload({ imageBase64: jpeg, text: text.trim() });
    setText('');
  };

  return (
    <div className="wa-page">
      <div className="rec-head">
        <div>
          <div className="simple-title-row">
            <h1 className="simple-h1">WhatsApp Mode</h1>
            <InfoTip
              title="Run Your Shop Over WhatsApp"
              lines={[
                `Webhook endpoint: ${waStatus.webhookPath} (Meta Cloud API ready)`,
                waStatus.metaConfigured
                  ? 'Connected to live Meta WhatsApp Business number.'
                  : 'Use this live bridge now — add WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID in Vercel env to connect a real phone number.',
                'Voice notes transcribe via Saaras v4 (11 Indian languages).',
                'Bill/receipt photos extract total & GST via gemma4 and save straight into the database.',
                'Fast text entries like "Sold 6 lattes ₹1,200" use a 0-token instant parser!',
              ]}
              align="left"
            />
          </div>
          <p className="simple-sub">
            No app habit needed — text, send a voice note, or snap a bill. kili updates your database instantly.
          </p>
        </div>
        <span className={`svc-pill ${waStatus.metaConfigured ? 'is-ok' : 'is-ready'}`}>
          {waStatus.metaConfigured ? 'Meta Live' : 'Live Bridge'}
        </span>
      </div>

      {/* Quick Test Messages */}
      <div className="pulse-quick-row">
        {QUICK_WA.map((q) => (
          <button key={q} type="button" className="quick-chip" disabled={sending} onClick={() => void sendPayload({ text: q })}>
            {q}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="wa-box">
        <div className="wa-scroll">
          {messages.length === 0 ? (
            <div className="wa-empty">
              <strong>Try sending a real shop message</strong>
              <span>Type &ldquo;Sold 6 cold brews ₹1,200 cash&rdquo;, tap the mic for a voice note, or attach a bill photo.</span>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`wa-msg is-${m.direction}`}>
                <div className="wa-bubble">
                  {m.mediaLabel && <em className="wa-media-tag">{m.mediaLabel}</em>}
                  <p>{m.text}</p>
                  <span className="wa-time">
                    {new Date(m.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="wa-msg is-out">
              <div className="wa-bubble is-pending"><p>Processing…</p></div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {lastMode && (
          <div className="wa-mode-bar">
            <span>Last action: {lastMode}</span>
          </div>
        )}

        <form
          className="wa-composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            const msg = text;
            setText('');
            void sendPayload({ text: msg });
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void handlePhotoDoc(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn-ghost-xs wa-btn-h" onClick={() => fileRef.current?.click()} title="Send bill/receipt photo">
            + Bill Photo
          </button>
          <button
            type="button"
            className={`pulse-mic-btn ${recording ? 'is-live' : ''}`}
            onClick={() => void toggleVoiceNote()}
            title={recording ? 'Stop & send voice note' : 'Record WhatsApp voice note'}
          >
            <MicIcon />
          </button>
          <input
            className="wa-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={recording ? 'Recording voice note… tap mic to send' : 'Type a sale, expense, payment, or ask "How is my shop?"'}
          />
          <button type="submit" className="pulse-scan-btn" disabled={sending || !text.trim()}>
            <span>Send</span>
            <ArrowRightIcon />
          </button>
        </form>
      </div>
    </div>
  );
}
