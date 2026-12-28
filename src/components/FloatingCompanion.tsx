import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AvatarVisualMode, CoachGender } from '../data/coachProfiles';
import type { JarvisMood } from '../services/jarvis';
import { JarvisAvatar } from './JarvisAvatar';
import { CheckIcon, MicIcon, VolumeOffIcon, VolumeOnIcon } from './Icons';

interface FloatingCompanionProps {
  pipWindow: Window;
  name: string;
  gender: CoachGender;
  visualMode?: AvatarVisualMode;
  mood: JarvisMood;
  activeAnchor: string;
  timerText: string;
  caption: string;
  speaking: boolean;
  listening: boolean;
  hearing: boolean;
  thinking: boolean;
  micLevel: number;
  muted: boolean;
  screenActive: boolean;
  videoStream?: MediaStream | null;
  lipSyncState?: 'idle' | 'connecting' | 'live' | 'error';
  onToggleVisualMode?: () => void;
  onCompleteAnchor: () => void;
  onToggleMute: () => void;
  onToggleMic: () => void;
  onSendCommand: (text: string) => void;
  onClose: () => void;
}

/**
 * Always-on-top Document Picture-in-Picture side-of-laptop companion.
 * Lives cleanly beside VS Code, Chrome, Figma, or Notion with the live anime portrait!
 */
export function FloatingCompanion({
  pipWindow,
  name,
  gender,
  visualMode = 'avatar',
  mood,
  activeAnchor,
  timerText,
  caption,
  speaking,
  listening,
  hearing,
  thinking,
  micLevel,
  muted,
  screenActive,
  videoStream = null,
  lipSyncState = 'idle',
  onToggleVisualMode,
  onCompleteAnchor,
  onToggleMute,
  onToggleMic,
  onSendCommand,
  onClose,
}: FloatingCompanionProps) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const doc = pipWindow.document;
    const existing = doc.head.querySelectorAll('[data-kili-pip]');
    existing.forEach((n) => n.remove());

    for (const styleSheet of Array.from(document.styleSheets)) {
      try {
        if (styleSheet.href) {
          const link = doc.createElement('link');
          link.rel = 'stylesheet';
          link.href = styleSheet.href;
          link.setAttribute('data-kili-pip', '1');
          doc.head.appendChild(link);
        } else {
          const style = doc.createElement('style');
          style.setAttribute('data-kili-pip', '1');
          style.textContent = Array.from(styleSheet.cssRules)
            .map((r) => r.cssText)
            .join('\n');
          doc.head.appendChild(style);
        }
      } catch {
        // skip cross-origin sheets safely
      }
    }

    doc.title = `${name} · kili`;
    doc.body.style.margin = '0';
    doc.body.style.overflow = 'hidden';
    doc.body.style.background = '#ffffff';

    const handlePageHide = () => onClose();
    pipWindow.addEventListener('pagehide', handlePageHide);
    return () => {
      pipWindow.removeEventListener('pagehide', handlePageHide);
    };
  }, [pipWindow, name, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    onSendCommand(t);
  };

  return createPortal(
    <div className="pip-shell">
      <div className="pip-avatar-box">
        <JarvisAvatar
          name={name}
          gender={gender}
          visualMode={visualMode}
          mood={mood}
          speaking={speaking}
          listening={listening}
          hearing={hearing}
          thinking={thinking}
          micLevel={micLevel}
          screenActive={screenActive}
          videoStream={videoStream}
          lipSyncState={lipSyncState}
          onToggleVisualMode={onToggleVisualMode}
          compact
        />
      </div>

      <button type="button" className="pip-anchor" onClick={onCompleteAnchor} title="Mark focus anchor done (+25 XP)">
        <span className="pip-anchor-check">
          <CheckIcon />
        </span>
        <span className="pip-anchor-text">{activeAnchor || 'Tap to set your 1 focus thing'}</span>
        <span className="pip-anchor-time">{timerText}</span>
      </button>

      <p className="pip-caption">{hearing ? 'Listening…' : thinking ? 'On it…' : caption}</p>

      <form className="pip-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="pip-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Ask ${name}…`}
          aria-label={`Ask ${name}`}
        />
        <button
          type="button"
          className={`pip-icon ${listening ? 'is-on' : ''}`}
          onClick={onToggleMic}
          aria-label="Toggle live mic"
        >
          <MicIcon />
        </button>
        <button
          type="button"
          className={`pip-icon ${muted ? 'is-muted' : ''}`}
          onClick={onToggleMute}
          aria-label="Toggle voice mute"
        >
          {muted ? <VolumeOffIcon /> : <VolumeOnIcon />}
        </button>
      </form>
    </div>,
    pipWindow.document.body,
  );
}
