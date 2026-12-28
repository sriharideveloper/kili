import { useMemo, useRef, useState } from 'react';
import type {
  FocusBox,
  HeatmapCell,
  SkydiveCursor,
  SkydiveOverlayItem,
} from '../services/skydive';

export interface FilmstripFrame {
  id: string;
  thumbnail: string;
  stepNum: number;
  label: string;
  confidence?: number;
  overlays: SkydiveOverlayItem[];
  cursor: SkydiveCursor | null;
  heatmap?: HeatmapCell[];
}

interface SkydiveViewportProps {
  frameUrl: string;
  videoElRef?: React.RefObject<HTMLVideoElement | null>;
  usingDisplayMedia: boolean;
  overlays: SkydiveOverlayItem[];
  cursor: SkydiveCursor | null;
  cursorTrail: Array<{ x: number; y: number }>;
  heatmap: HeatmapCell[];
  showHeatmap: boolean;
  focusBox: FocusBox | null;
  onFocusBoxChange: (box: FocusBox | null) => void;
  filmstrip: FilmstripFrame[];
  activeFrameId: string | null;
  onSelectFrame: (frame: FilmstripFrame) => void;
  statusLabel: string;
  modelLabel: string;
  latencyMs: number | null;
  screenType?: string;
  isActing: boolean;
  overlayEnabled: boolean;
  onQuickPrompt: (prompt: string) => void;
  onStartLiveScreen: () => void;
  onStartNativeCapture: () => void;
  onToggleHeatmap: () => void;
}

const STARTER_PROMPTS = [
  { label: 'Highlight & explain screen', prompt: 'Inspect my screen with Clef, highlight the key area, and explain briefly.' },
  { label: 'Draft follow-up email', prompt: 'Open Gmail and draft a sharp follow-up email summarizing today’s demo.' },
  { label: 'Build a Pomodoro widget', prompt: 'Build a sleek dark-mode Pomodoro timer HTML widget and open it in the browser.' },
  { label: 'Search Sarvam updates', prompt: 'Search Google for the latest Sarvam AI model updates.' },
];

export function SkydiveViewport({
  frameUrl,
  videoElRef,
  usingDisplayMedia,
  overlays,
  cursor,
  cursorTrail,
  heatmap,
  showHeatmap,
  focusBox,
  onFocusBoxChange,
  filmstrip,
  activeFrameId,
  onSelectFrame,
  statusLabel,
  modelLabel,
  latencyMs,
  screenType,
  isActing,
  overlayEnabled,
  onQuickPrompt,
  onStartLiveScreen,
  onStartNativeCapture,
  onToggleHeatmap,
}: SkydiveViewportProps) {
  const hasVisual = Boolean(usingDisplayMedia || frameUrl);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);

  const toNorm = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 500, y: 500 };
    return {
      x: Math.max(0, Math.min(1000, Math.round(((e.clientX - rect.left) / rect.width) * 1000))),
      y: Math.max(0, Math.min(1000, Math.round(((e.clientY - rect.top) / rect.height) * 1000))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasVisual || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const pt = toNorm(e);
    setDragStart(pt);
    setDragCurr(pt);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    setDragCurr(toNorm(e));
  };

  const handlePointerUp = () => {
    if (!dragStart || !dragCurr) {
      setDragStart(null);
      setDragCurr(null);
      return;
    }
    const x = Math.min(dragStart.x, dragCurr.x);
    const y = Math.min(dragStart.y, dragCurr.y);
    const w = Math.abs(dragCurr.x - dragStart.x);
    const h = Math.abs(dragCurr.y - dragStart.y);
    if (w >= 26 && h >= 22) {
      onFocusBoxChange({ x, y, w, h });
    }
    setDragStart(null);
    setDragCurr(null);
  };

  const previewBox =
    dragStart && dragCurr
      ? {
          x: Math.min(dragStart.x, dragCurr.x),
          y: Math.min(dragStart.y, dragCurr.y),
          w: Math.abs(dragCurr.x - dragStart.x),
          h: Math.abs(dragCurr.y - dragStart.y),
        }
      : focusBox;

  const maxHeat = useMemo(() => {
    let m = 0.01;
    for (const c of heatmap) if (c.p > m) m = c.p;
    return m;
  }, [heatmap]);

  const renderedHeatmap = useMemo(() => {
    if (!showHeatmap || heatmap.length === 0) return null;
    return heatmap.map((cell) => {
      const norm = Math.min(1, cell.p / maxHeat);
      if (norm < 0.22) return null;
      const isPeak = norm > 0.96;
      const x = cell.col * 200;
      const y = cell.row * 200;
      return (
        <g key={`${cell.col}-${cell.row}`}>
          <rect
            x={x + 4}
            y={y + 4}
            width={192}
            height={192}
            rx={14}
            fill={isPeak ? 'rgba(56, 189, 248, 0.22)' : `rgba(139, 92, 246, ${(norm * 0.16).toFixed(3)})`}
            stroke={isPeak ? 'rgba(56, 189, 248, 0.72)' : 'rgba(167, 139, 250, 0.28)'}
            strokeWidth={isPeak ? 2.5 : 1}
          />
          {norm >= 0.45 ? (
            <text
              x={x + 16}
              y={y + 28}
              fill={isPeak ? '#e0f2fe' : '#ddd6fe'}
              fontSize={16}
              fontWeight={700}
              opacity={0.9}
            >
              {Math.round(cell.p * 100)}%
            </text>
          ) : null}
        </g>
      );
    });
  }, [showHeatmap, heatmap, maxHeat]);

  const trailPath = useMemo(() => {
    if (!overlayEnabled || cursorTrail.length < 2) return null;
    const d = cursorTrail.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    return (
      <path
        d={d}
        fill="none"
        stroke="url(#sky-trail-grad)"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="8 6"
      />
    );
  }, [overlayEnabled, cursorTrail]);

  const renderedOverlays = useMemo(() => {
    if (!overlayEnabled || overlays.length === 0) return null;
    return overlays.map((ov, idx) => {
      const key = `${ov.type}-${idx}`;
      if (ov.type === 'box') {
        const x = ov.x ?? 400;
        const y = ov.y ?? 400;
        const w = ov.w ?? 140;
        const h = ov.h ?? 64;
        return (
          <g key={key} className="sv-overlay-fade">
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={10}
              fill="rgba(56, 189, 248, 0.11)"
              stroke={ov.color}
              strokeWidth={3}
            />
            {ov.label ? (
              <g transform={`translate(${x}, ${Math.max(8, y - 28)})`}>
                <rect width={Math.max(92, ov.label.length * 7.8 + 18)} height={23} rx={7} fill="#0b1220" stroke={ov.color} strokeWidth={1.6} />
                <text x={10} y={15.5} fill="#f8fafc" fontSize={12} fontWeight={600}>
                  {ov.label.slice(0, 38)}
                </text>
              </g>
            ) : null}
          </g>
        );
      }

      if (ov.type === 'circle') {
        const cx = ov.x ?? 500;
        const cy = ov.y ?? 500;
        const r = ov.r ?? 42;
        return (
          <g key={key} className="sv-overlay-fade">
            <circle cx={cx} cy={cy} r={r} fill="rgba(34, 211, 238, 0.08)" stroke={ov.color} strokeWidth={3} />
            <circle cx={cx} cy={cy} r={r + 8} fill="none" stroke={ov.color} strokeWidth={1.2} strokeDasharray="6 6" opacity={0.7} />
            {ov.label ? (
              <g transform={`translate(${Math.max(12, Math.min(820, cx - 64))}, ${Math.max(8, cy - r - 30)})`}>
                <rect width={Math.max(88, ov.label.length * 7.8 + 16)} height={22} rx={7} fill="#0b1220" stroke={ov.color} strokeWidth={1.5} />
                <text x={9} y={15} fill="#f8fafc" fontSize={12} fontWeight={600}>
                  {ov.label.slice(0, 32)}
                </text>
              </g>
            ) : null}
          </g>
        );
      }

      if (ov.type === 'arrow') {
        const x1 = ov.x ?? 360;
        const y1 = ov.y ?? 360;
        const x2 = ov.toX ?? 500;
        const y2 = ov.toY ?? 500;
        return (
          <g key={key} className="sv-overlay-fade">
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={ov.color}
              strokeWidth={4}
              strokeLinecap="round"
              markerEnd="url(#sky-arrow-head)"
            />
            {ov.label ? (
              <g transform={`translate(${x1}, ${Math.max(8, y1 - 28)})`}>
                <rect width={Math.max(82, ov.label.length * 7.6 + 16)} height={22} rx={7} fill="#0b1220" stroke={ov.color} strokeWidth={1.4} />
                <text x={8} y={15} fill="#f8fafc" fontSize={11.5} fontWeight={600}>
                  {ov.label.slice(0, 30)}
                </text>
              </g>
            ) : null}
          </g>
        );
      }

      if (ov.type === 'ripple') {
        const cx = ov.x ?? 500;
        const cy = ov.y ?? 500;
        return (
          <g key={key} className="sv-ripple-group">
            <circle cx={cx} cy={cy} r={22} fill="none" stroke={ov.color} strokeWidth={3} className="sv-ripple-ring" />
            <circle cx={cx} cy={cy} r={7} fill={ov.color} stroke="#ffffff" strokeWidth={2} />
          </g>
        );
      }

      if (ov.type === 'path' && ov.points && ov.points.length >= 2) {
        const d = ov.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
        return (
          <path key={key} d={d} fill="none" stroke={ov.color} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        );
      }

      if (ov.type === 'label' && ov.label) {
        const x = ov.x ?? 420;
        const y = ov.y ?? 140;
        return (
          <g key={key} className="sv-overlay-fade" transform={`translate(${x}, ${y})`}>
            <rect width={Math.max(96, ov.label.length * 8 + 20)} height={28} rx={9} fill="#0b1220" stroke={ov.color} strokeWidth={1.8} />
            <text x={11} y={18} fill="#f8fafc" fontSize={12.5} fontWeight={600}>
              {ov.label.slice(0, 44)}
            </text>
          </g>
        );
      }

      return null;
    });
  }, [overlayEnabled, overlays]);

  return (
    <div className={`sky-stage ${isActing ? 'is-acting' : ''}`}>
      {hasVisual ? (
        <div
          ref={frameRef}
          className="sky-feed-frame"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          title="Drag directly on the screen to pin a focus target for Clef"
        >
          {usingDisplayMedia ? (
            <video ref={videoElRef} className="sky-feed-media" autoPlay muted playsInline />
          ) : (
            <img src={frameUrl} alt="Live desktop feed" className="sky-feed-media" draggable={false} />
          )}

          {/* SVG Heatmap + Ghost Cursor Trail + Overlays + Draw-to-Focus Box */}
          <svg
            className="sky-feed-svg"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <marker id="sky-arrow-head" markerWidth="10" markerHeight="10" refX="7" refY="5" orient="auto">
                <path d="M0,1 L8,5 L0,9 z" fill="#38bdf8" />
              </marker>
              <linearGradient id="sky-trail-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(139,92,246,0.2)" />
                <stop offset="100%" stopColor="rgba(56,189,248,0.9)" />
              </linearGradient>
            </defs>
            {renderedHeatmap}
            {trailPath}
            {renderedOverlays}
            {previewBox ? (
              <g>
                <rect
                  x={previewBox.x}
                  y={previewBox.y}
                  width={previewBox.w}
                  height={previewBox.h}
                  rx={10}
                  fill="rgba(56, 189, 248, 0.14)"
                  stroke="#facc15"
                  strokeWidth={3}
                  strokeDasharray="10 6"
                />
                <text x={previewBox.x + 8} y={Math.max(18, previewBox.y - 8)} fill="#fef08a" fontSize={14} fontWeight={700}>
                  PINNED TARGET
                </text>
              </g>
            ) : null}
          </svg>

          {overlayEnabled && cursor ? (
            <div
              className="sky-ai-cursor"
              style={{
                left: `${Math.max(1, Math.min(98, cursor.x / 10))}%`,
                top: `${Math.max(1, Math.min(98, cursor.y / 10))}%`,
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 3L19 10.5L11.5 12.5L9.5 20L4 3Z"
                  fill="#0ea5e9"
                  stroke="#ffffff"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </svg>
              {cursor.label ? <span className="sky-ai-cursor__tag">{cursor.label}</span> : null}
            </div>
          ) : null}

          <div className="sky-feed-badges">
            <span className="sky-chip sky-chip--live">
              <span className="sky-live-dot" />
              {usingDisplayMedia ? 'LIVE STREAM' : 'DESKTOP FEED'}
            </span>
            {screenType ? <span className="sky-chip">{screenType.replace('_', ' ')}</span> : null}
            {statusLabel ? <span className="sky-chip">{statusLabel}</span> : null}
            {latencyMs !== null ? (
              <span className="sky-chip sky-chip--mono">
                {latencyMs}ms · {modelLabel}
              </span>
            ) : null}
          </div>

          <div className="sky-feed-tools">
            <button
              type="button"
              className={`sky-chip-btn ${showHeatmap ? 'is-on' : ''}`}
              onClick={onToggleHeatmap}
            >
              Clef Heatmap
            </button>
            {focusBox ? (
              <button
                type="button"
                className="sky-chip-btn is-warn"
                onClick={() => onFocusBoxChange(null)}
              >
                Clear target ×
              </button>
            ) : (
              <span className="sky-chip">Drag to pin target</span>
            )}
          </div>

          {/* Step Replay Filmstrip Scrubber */}
          {filmstrip.length > 0 ? (
            <div className="sky-filmstrip">
              {filmstrip.map((frame) => (
                <button
                  key={frame.id}
                  type="button"
                  className={`sky-film-thumb ${activeFrameId === frame.id ? 'is-active' : ''}`}
                  onClick={() => onSelectFrame(frame)}
                  title={`Step ${frame.stepNum}: ${frame.label}`}
                >
                  <img src={frame.thumbnail} alt="" />
                  <span className="sky-film-thumb__tag">
                    #{frame.stepNum}
                    {typeof frame.confidence === 'number' ? ` · ${Math.round(frame.confidence * 100)}%` : ''}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="sky-empty">
          <div className="sky-empty__halo" />
          <div className="sky-pure-badge">100% PURE SARVAM STACK</div>
          <h1 className="sky-empty__title">Skydive, sovereign on Sarvam.</h1>
          <p className="sky-empty__sub">
            2-stage <strong>Clef 27B</strong> spatial grounding with live probability heatmaps,{' '}
            <strong>Sarvam 105B</strong> planning, <strong>Prism</strong> barge-in, <strong>Saaras v4</strong> voice, and <strong>Bulbul v3</strong> speech.
          </p>
          <div className="sky-empty__cta">
            <button type="button" className="sky-btn sky-btn--primary" onClick={onStartNativeCapture}>
              Connect Desktop Feed
            </button>
            <button type="button" className="sky-btn sky-btn--ghost" onClick={onStartLiveScreen}>
              Share Window / Tab
            </button>
          </div>
          <div className="sky-arch-strip">
            <span>Clef 27B</span>
            <i>→</i>
            <span>Sarvam 105B</span>
            <i>→</i>
            <span>Prism</span>
            <i>→</i>
            <span>Saaras v4</span>
            <i>→</i>
            <span>Bulbul v3</span>
          </div>
          <div className="sky-starters">
            {STARTER_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="sky-starter"
                onClick={() => onQuickPrompt(item.prompt)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
