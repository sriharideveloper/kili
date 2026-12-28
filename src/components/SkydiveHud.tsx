import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon, MicIcon, VolumeOffIcon, VolumeOnIcon } from './Icons';
import { VoiceOrb } from './VoiceOrb';
import type { SkydiveMode } from '../services/skydive';

interface SkydiveHudProps {
  pipWindow: Window;
  orbState: 'idle' | 'watching' | 'listening' | 'hearing' | 'acting' | 'speaking' | 'paused' | 'error';
  level: number;
  statusText: string;
  caption: string;
  mode: SkydiveMode;
  isRunning: boolean;
  micOn: boolean;
  muted: boolean;
  onSubmitCommand: (cmd: string) => void;
  onStop: () => void;
  onToggleMic: () => void;
  onToggleMute: () => void;
  onToggleMode: () => void;
  onClose: () => void;
}

/**
 * Exact replica of OpenAI Skydive's compact floating always-on-top HUD pill.
 * Uses Document Picture-in-Picture so it hovers cleanly over any desktop app!
 */
export function SkydiveHud({
  pipWindow,
  orbState,
  level,
  statusText,
  caption,
  mode,
  isRunning,
  micOn,
  muted,
  onSubmitCommand,
  onStop,
  onToggleMic,
  onToggleMute,
  onToggleMode,
  onClose,
}: SkydiveHudProps) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const doc = pipWindow.document;
    doc.head.querySelectorAll('[data-sky-pip]').forEach((n) => n.remove());

    for (const sheet of Array.from(document.styleSheets)) {
      try {
        if (sheet.href) {
          const link = doc.createElement('link');
          link.rel = 'stylesheet';
          link.href = sheet.href;
          link.setAttribute('data-sky-pip', '1');
          doc.head.appendChild(link);
        } else {
          const style = doc.createElement('style');
          style.setAttribute('data-sky-pip', '1');
          style.textContent = Array.from(sheet.cssRules)
            .map((r) => r.cssText)
            .join('\n');
          doc.head.appendChild(style);
        }
      } catch {
        // skip cross-origin
      }
    }

    doc.title = 'Skydive HUD';
    doc.body.style.margin = '0';
    doc.body.style.background = '#0d0d0f';
    doc.body.style.overflow = 'hidden';

    const onHide = () => onClose();
    pipWindow.addEventListener('pagehide', onHide);
    return () => pipWindow.removeEventListener('pagehide', onHide);
  }, [pipWindow, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    onSubmitCommand(text);
  };

  return createPortal(
    <div className="sky-hud">
      <div className="sky-hud__row">
        <div className="sky-hud__lead">
          <VoiceOrb state={orbState} level={level} size="sm" />
          <div className="sky-hud__meta">
            <span className="sky-hud__status">{statusText}</span>
            <span className="sky-hud__cap">{caption}</span>
          </div>
        </div>
        <div className="sky-hud__controls">
          <button
            type="button"
            className={`sky-hud__mode ${mode === 'control' ? 'is-control' : ''}`}
            onClick={onToggleMode}
            title="Switch Guide vs Control Desktop"
          >
            {mode === 'control' ? 'Control' : 'Guide'}
          </button>
          <button
            type="button"
            className={`sky-icon-btn ${micOn ? 'is-active' : ''}`}
            onClick={onToggleMic}
            title="Toggle live mic"
          >
            <MicIcon />
          </button>
          <button
            type="button"
            className={`sky-icon-btn ${muted ? 'is-muted' : ''}`}
            onClick={onToggleMute}
            title="Toggle voice"
          >
            {muted ? <VolumeOffIcon /> : <VolumeOnIcon />}
          </button>
          {isRunning ? (
            <button type="button" className="sky-stop-pill sky-stop-pill--sm" onClick={onStop}>
              Stop
            </button>
          ) : (
            <button type="button" className="sky-icon-btn" onClick={onClose} title="Close HUD">
              <CloseIcon />
            </button>
          )}
        </div>
      </div>
      <form className="sky-hud__form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="sky-hud__input"
          placeholder="Tell Skydive what to do or redirect…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="sky-hud__send">
          Run
        </button>
      </form>
    </div>,
    pipWindow.document.body,
  );
}
