interface VoiceOrbProps {
  state: 'idle' | 'watching' | 'listening' | 'hearing' | 'acting' | 'speaking' | 'paused' | 'error';
  level?: number;
  size?: 'sm' | 'md' | 'lg';
}

export function VoiceOrb({ state, level = 0, size = 'md' }: VoiceOrbProps) {
  const scale = state === 'hearing' ? 1 + Math.min(0.26, level * 0.32) : state === 'speaking' ? 1.08 : 1;
  return (
    <span
      className={`sky-orb sky-orb--${size} sky-orb--${state}`}
      style={{ transform: `scale(${scale.toFixed(3)})` }}
      aria-hidden="true"
    >
      <span className="sky-orb__core" />
      <span className="sky-orb__ring" />
    </span>
  );
}
