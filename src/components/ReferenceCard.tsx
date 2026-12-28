import { useMemo, useState } from 'react';
import { generateDemoPose } from '../engine/demoPoses';
import { LM, SKELETON_CONNECTIONS } from '../engine/poseMath';
import type { LanguageCode, StanceDefinition } from '../types';

interface ReferenceCardProps {
  stance: StanceDefinition;
  language: LanguageCode;
  variant?: 'floating' | 'inline';
  sessionStep?: string;
}

/**
 * Lightweight, geometrically exact risograph Reference Form Card rendered straight
 * from the active stance's target coordinates (works offline for all 20 forms).
 */
export function ReferenceCard({
  stance,
  language,
  variant = 'floating',
  sessionStep,
}: ReferenceCardProps) {
  const [collapsed, setCollapsed] = useState(false);

  const targetLm = useMemo(() => generateDemoPose(stance.id, 0, 0), [stance.id]);
  const locKey = language === 'ml-IN' || language === 'hi-IN' ? language : 'en-IN';
  const title = stance.localized[locKey].title;

  const toSvg = (idx: number): [number, number] => {
    const p = targetLm[idx];
    // Map normalized [0..1] comfortably into 100x104 card canvas
    return [10 + p.x * 80, 6 + p.y * 88];
  };

  const [nx, ny] = toSvg(LM.NOSE);

  if (variant === 'floating' && collapsed) {
    return (
      <button
        type="button"
        className="ref-card-collapsed"
        aria-label="Show reference pose"
        onClick={() => setCollapsed(false)}
      >
        REF
      </button>
    );
  }

  return (
    <aside
      className={`ref-card ref-card--${variant}`}
      aria-label={`Reference pose for ${title}`}
      onClick={variant === 'floating' ? () => setCollapsed(true) : undefined}
      title={variant === 'floating' ? 'Tap to minimize reference' : undefined}
    >
      <div className="ref-card__head">
        <span>{sessionStep ? `REF · ${sessionStep}` : 'REFERENCE'}</span>
        {variant === 'floating' && <span className="ref-card__min">−</span>}
      </div>
      <div className="ref-card__art">
        <svg viewBox="0 0 100 96" className="ref-card__svg" aria-hidden="true">
          {/* Subtle arch frame */}
          <path
            d="M16 86 V38 Q16 14 50 10 Q84 14 84 38 V86"
            fill="none"
            stroke="rgba(241, 228, 195, 0.28)"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
          <line
            x1="12"
            y1="86"
            x2="88"
            y2="86"
            stroke="rgba(241, 228, 195, 0.45)"
            strokeWidth="1.4"
          />
          {/* Target form shadow pass */}
          {SKELETON_CONNECTIONS.map(([a, b], i) => {
            const [ax, ay] = toSvg(a);
            const [bx, by] = toSvg(b);
            return (
              <line
                key={`s-${i}`}
                x1={ax}
                y1={ay}
                x2={bx}
                y2={by}
                stroke="#211510"
                strokeWidth="5.4"
                strokeLinecap="round"
                opacity="0.55"
              />
            );
          })}
          {/* Target form crisp cream/emerald lines */}
          {SKELETON_CONNECTIONS.map(([a, b], i) => {
            const [ax, ay] = toSvg(a);
            const [bx, by] = toSvg(b);
            return (
              <line
                key={i}
                x1={ax}
                y1={ay}
                x2={bx}
                y2={by}
                stroke="#f1e4c3"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            );
          })}
          {/* Key joint nodes in patina emerald */}
          {[
            LM.LEFT_SHOULDER,
            LM.RIGHT_SHOULDER,
            LM.LEFT_ELBOW,
            LM.RIGHT_ELBOW,
            LM.LEFT_WRIST,
            LM.RIGHT_WRIST,
            LM.LEFT_HIP,
            LM.RIGHT_HIP,
            LM.LEFT_KNEE,
            LM.RIGHT_KNEE,
            LM.LEFT_ANKLE,
            LM.RIGHT_ANKLE,
          ].map((idx) => {
            const [cx, cy] = toSvg(idx);
            return (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r="2.4"
                fill="#3ad197"
                stroke="#211510"
                strokeWidth="0.9"
              />
            );
          })}
          {/* Head circle */}
          <circle
            cx={nx}
            cy={ny}
            r="6.2"
            fill="#243e31"
            stroke="#f1e4c3"
            strokeWidth="2.2"
          />
        </svg>
      </div>
      <div className="ref-card__foot">{title}</div>
    </aside>
  );
}
