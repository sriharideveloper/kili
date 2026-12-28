import { useEffect, useRef } from 'react';
import type { AvatarVisualMode, CoachGender } from '../data/coachProfiles';
import { getAvatarForGender } from '../data/coachProfiles';
import type { JarvisMood } from '../services/jarvis';
import { WaveformBars } from './WaveformBars';

interface JarvisAvatarProps {
  name: string;
  gender: CoachGender;
  visualMode?: AvatarVisualMode;
  mood: JarvisMood;
  speaking: boolean;
  listening: boolean;
  hearing: boolean;
  thinking: boolean;
  micLevel: number;
  screenActive: boolean;
  videoStream?: MediaStream | null;
  lipSyncState?: 'idle' | 'connecting' | 'live' | 'error';
  compact?: boolean;
  onQuickSwapGender?: () => void;
  onToggleVisualMode?: () => void;
}

/**
 * Dual-mode living companion visual:
 *  - 'avatar' (default): sleek circular talking portrait/Simli WebRTC orb with audio-reactive aura ring
 *  - 'halo': ultra-minimal kinetic emerald Aura / Halo orb (no face — pure focus body-doubling presence)
 */
export function JarvisAvatar({
  name,
  gender,
  visualMode = 'avatar',
  mood,
  speaking,
  listening,
  hearing,
  thinking,
  micLevel,
  screenActive,
  videoStream = null,
  lipSyncState = 'idle',
  compact = false,
  onQuickSwapGender,
  onToggleVisualMode,
}: JarvisAvatarProps) {
  const avatar = getAvatarForGender(gender);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = visualMode === 'avatar' && lipSyncState === 'live' && Boolean(videoStream);
  const pulseScale = speaking
    ? 1.07
    : hearing
      ? 1.02 + Math.min(0.14, micLevel * 0.14)
      : thinking
        ? 1.04
        : 1;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (videoStream && lipSyncState === 'live' && visualMode === 'avatar') {
      if (el.srcObject !== videoStream) {
        el.srcObject = videoStream;
      }
      void el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [videoStream, lipSyncState, visualMode]);

  const statusLabel =
    lipSyncState === 'connecting'
      ? 'CONNECTING…'
      : hasLiveVideo
        ? speaking
          ? 'LIVE LIP-SYNC'
          : 'VIDEO READY'
        : thinking
          ? 'THINKING…'
          : speaking
            ? 'SPEAKING'
            : hearing
              ? 'HEARING YOU'
              : listening
                ? 'LIVE MIC'
                : screenActive
                  ? 'SEEING SCREEN'
                  : 'ONLINE';

  const tone: 'amber' | 'emerald' | 'listening' = hearing
    ? 'listening'
    : mood === 'alert' || lipSyncState === 'error'
      ? 'amber'
      : 'emerald';

  return (
    <div
      className={`avatar-stage avatar-stage--${mood} mode-${visualMode} ${compact ? 'is-compact' : ''} ${speaking ? 'is-speaking' : ''} ${thinking ? 'is-thinking' : ''} ${hearing ? 'is-hearing' : ''} ${hasLiveVideo ? 'has-live-video' : ''}`}
      style={{ '--audio-scale': String(pulseScale) } as React.CSSProperties}
    >
      {/* Top corner controls */}
      <div className="avatar-top-row">
        <span className={`avatar-status-pill ${hasLiveVideo ? 'is-lipsync' : ''}`}>
          <span className={`status-dot status-dot--${tone}`} />
          {statusLabel}
        </span>

        <div className="avatar-corner-btns">
          {onToggleVisualMode && (
            <button
              type="button"
              className="avatar-swap-btn"
              onClick={onToggleVisualMode}
              title={visualMode === 'avatar' ? 'Switch to minimal Aura / Halo orb' : 'Switch back to talking Avatar'}
            >
              {visualMode === 'avatar' ? 'Halo' : 'Avatar'}
            </button>
          )}
          {!compact && onQuickSwapGender && visualMode === 'avatar' && (
            <button
              type="button"
              className="avatar-swap-btn"
              onClick={onQuickSwapGender}
              title={`Switch to ${gender === 'female' ? 'Mateo (Him)' : 'Lina (Her)'}`}
            >
              {gender === 'female' ? 'Him' : 'Her'}
            </button>
          )}
        </div>
      </div>

      {/* Centered Round Talking Orb OR Kinetic Aura Halo */}
      <div className="orb-center">
        <div className="orb-ring orb-ring--outer" aria-hidden="true" />
        <div className="orb-ring orb-ring--mid" aria-hidden="true" />

        {visualMode === 'halo' ? (
          <div className="halo-core" aria-label={`${name} aura companion`}>
            <div className="halo-swirl" />
            <div className="halo-inner">
              <span className="halo-initial">{(name || 'K').slice(0, 1).toUpperCase()}</span>
            </div>
          </div>
        ) : (
          <div className="avatar-orb">
            <img
              src={avatar.src}
              alt={`${name} — talking AI companion`}
              className={`avatar-img ${hasLiveVideo ? 'is-behind-video' : ''}`}
              draggable={false}
            />
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`avatar-video ${hasLiveVideo ? 'is-visible' : ''}`}
              aria-label={`${name} real-time lip-synced video`}
            />
          </div>
        )}
      </div>

      {/* Bottom identity + live waveform */}
      <div className="avatar-bottom-bar">
        <div className="avatar-name-wrap">
          <span className="avatar-name">{name}</span>
          {!compact && (
            <span className="avatar-sub">
              {hasLiveVideo
                ? 'SIMLI WEBRTC · BULBUL V3'
                : visualMode === 'halo'
                  ? 'AURA MODE · BODY DOUBLE'
                  : `${gender === 'female' ? 'HER' : 'HIM'} · BODY DOUBLE`}
            </span>
          )}
        </div>
        <WaveformBars active={speaking || hearing || thinking} tone={tone} />
      </div>
    </div>
  );
}
