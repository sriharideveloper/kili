interface WaveformBarsProps {
  active: boolean;
  tone: 'amber' | 'emerald' | 'listening';
}

export function WaveformBars({ active, tone }: WaveformBarsProps) {
  const barCount = 5;
  return (
    <div
      className={`waveform waveform--${tone} ${active ? 'is-active' : ''}`}
      aria-hidden="true"
    >
      {Array.from({ length: barCount }).map((_, idx) => (
        <span
          key={idx}
          className="waveform__bar"
          style={{ animationDelay: `${idx * 90}ms` }}
        />
      ))}
    </div>
  );
}
