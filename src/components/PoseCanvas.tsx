import { useEffect, useRef } from 'react';
import { KEY_JOINTS, LM, SKELETON_CONNECTIONS, matchColor, midpoint } from '../engine/poseMath';
import { buildTargetGuide } from '../engine/targetGuide';
import type { FramingCheck, NormalizedLandmark, PoseEvaluation } from '../types';

interface PoseCanvasProps {
  landmarks: NormalizedLandmark[] | null;
  evaluation: PoseEvaluation | null;
  framing: FramingCheck | null;
  holdProgress: number; // 0 -> 1
  mirrored: boolean;
  demoMode: boolean;
  showGuide: boolean;
  videoWidth: number;
  videoHeight: number;
}

/**
 * Draws a clean, thin editorial skeletal overlay (amber -> emerald), an anchor-scaled
 * target ghost silhouette + directional movement arrows, and a subtle circular hold timer.
 */
export function PoseCanvas({
  landmarks,
  evaluation,
  framing,
  holdProgress,
  mirrored,
  demoMode,
  showGuide,
  videoWidth,
  videoHeight,
}: PoseCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Map normalized coords to canvas coords.
    // Demo mode uses a square safe-stage centered between top pill & bottom caption bar.
    let drawW: number;
    let drawH: number;
    let offsetX: number;
    let offsetY: number;

    if (demoMode) {
      const topSafe = 128;
      const bottomSafe = 114;
      const availH = Math.max(220, height - topSafe - bottomSafe);
      const availW = Math.max(220, width - 36);
      const stage = Math.min(availW, availH / 0.88);
      drawW = stage;
      drawH = stage;
      offsetX = (width - drawW) * 0.5;
      offsetY = topSafe + (availH - drawH * 0.9) * 0.5 - drawH * 0.04;
    } else {
      const srcW = videoWidth || width;
      const srcH = videoHeight || height;
      const scale = Math.max(width / srcW, height / srcH);
      drawW = srcW * scale;
      drawH = srcH * scale;
      offsetX = (width - drawW) * 0.5;
      offsetY = (height - drawH) * 0.5;
    }

    const toScreen = (lm: NormalizedLandmark): [number, number] => {
      const nx = mirrored ? 1 - lm.x : lm.x;
      return [offsetX + nx * drawW, offsetY + lm.y * drawH];
    };

    // Subtle ground shadow + delicate vintage arch watermark in demo mode
    if (demoMode) {
      // Soft architectural Mughal arch silhouette faintly inked behind the practitioner
      const archW = Math.min(width * 0.72, drawW * 0.92);
      const archTop = Math.max(108, offsetY + drawH * 0.04);
      const floorY = offsetY + drawH * 0.895;
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 228, 195, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(width * 0.5 - archW * 0.5, floorY);
      ctx.lineTo(width * 0.5 - archW * 0.5, archTop + archW * 0.35);
      ctx.quadraticCurveTo(width * 0.5 - archW * 0.5, archTop + 18, width * 0.5, archTop);
      ctx.quadraticCurveTo(width * 0.5 + archW * 0.5, archTop + 18, width * 0.5 + archW * 0.5, archTop + archW * 0.35);
      ctx.lineTo(width * 0.5 + archW * 0.5, floorY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      const grad = ctx.createRadialGradient(
        width * 0.5,
        floorY,
        10,
        width * 0.5,
        floorY,
        Math.min(width, 460) * 0.54,
      );
      grad.addColorStop(0, 'rgba(33, 21, 16, 0.55)');
      grad.addColorStop(1, 'rgba(33, 21, 16, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(width * 0.5, floorY, Math.min(width, 460) * 0.48, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(241, 228, 195, 0.32)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.max(24, width * 0.5 - drawW * 0.5), floorY);
      ctx.lineTo(Math.min(width - 24, width * 0.5 + drawW * 0.5), floorY);
      ctx.stroke();
    }

    // Minimal corner guide brackets + glowing directional edge cues when camera can't see all of you
    if (framing && (!framing.ready || (framing.issue !== 'none' && framing.issue !== 'missing_legs'))) {
      const padX = Math.max(26, width * 0.12);
      const padTop = Math.max(88, height * 0.14);
      const padBottom = Math.max(108, height * 0.15);
      const corner = 24;
      const x1 = padX;
      const x2 = width - padX;
      const y1 = padTop;
      const y2 = height - padBottom;

      ctx.strokeStyle = framing.progress > 0 ? 'rgba(58, 209, 151, 0.72)' : 'rgba(243, 192, 79, 0.58)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1 + corner); ctx.lineTo(x1, y1); ctx.lineTo(x1 + corner, y1);
      ctx.moveTo(x2 - corner, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + corner);
      ctx.moveTo(x1, y2 - corner); ctx.lineTo(x1, y2); ctx.lineTo(x1 + corner, y2);
      ctx.moveTo(x2 - corner, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - corner);
      ctx.stroke();

      // Highlight the specific edge that needs adjustment
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
      const edgeGradColor = `rgba(243, 192, 79, ${0.22 + pulse * 0.25})`;
      if (framing.issue === 'clipped_top') {
        const g = ctx.createLinearGradient(0, 0, 0, 68);
        g.addColorStop(0, edgeGradColor); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, width, 68);
      } else if (framing.issue === 'clipped_left') {
        const g = ctx.createLinearGradient(0, 0, 68, 0);
        g.addColorStop(0, edgeGradColor); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 68, height);
      } else if (framing.issue === 'clipped_right') {
        const g = ctx.createLinearGradient(width, 0, width - 68, 0);
        g.addColorStop(0, edgeGradColor); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(width - 68, 0, 68, height);
      } else if (framing.issue === 'missing_legs') {
        const g = ctx.createLinearGradient(0, height, 0, height - 76);
        g.addColorStop(0, edgeGradColor); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(0, height - 76, width, 76);
      }
    }

    if (!landmarks || landmarks.length < 33) return;

    const overallAccuracy = evaluation ? evaluation.score / 100 : 0.45;
    const jointAccuracy = new Map<number, number>();
    if (evaluation) {
      for (const m of evaluation.metrics) {
        const prev = jointAccuracy.get(m.anchorIndex);
        if (prev === undefined || m.accuracy < prev) {
          jointAccuracy.set(m.anchorIndex, m.accuracy);
        }
      }
    }

    // 1. Anchor-scaled Target Ghost Silhouette + Directional Movement Arrows
    const guideAspect = demoMode ? 1 : (videoWidth || width) / Math.max(videoHeight || height, 1);
    const guide =
      showGuide && evaluation && !evaluation.inTargetZone && (!framing || framing.ready)
        ? buildTargetGuide(landmarks, evaluation, guideAspect)
        : null;

    if (guide) {
      const { ghost } = guide;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(241, 228, 195, 0.42)';
      ctx.lineWidth = demoMode ? 2.4 : 2;
      ctx.setLineDash([6, 6]);
      for (const [a, b] of SKELETON_CONNECTIONS) {
        const la = ghost[a];
        const lb = ghost[b];
        if (!la || !lb) continue;
        const [ax, ay] = toScreen(la);
        const [bx, by] = toScreen(lb);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Ghost head circle
      const [gnx, gny] = toScreen(ghost[LM.NOSE]);
      const gShoulderSpan = Math.hypot(
        toScreen(ghost[LM.LEFT_SHOULDER])[0] - toScreen(ghost[LM.RIGHT_SHOULDER])[0],
        toScreen(ghost[LM.LEFT_SHOULDER])[1] - toScreen(ghost[LM.RIGHT_SHOULDER])[1],
      );
      const gHeadR = Math.max(12, Math.min(26, gShoulderSpan * 0.26));
      ctx.strokeStyle = 'rgba(241, 228, 195, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(gnx, gny, gHeadR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Center line accent (spine from shoulder mid to hip mid)
    const shMid = midpoint(landmarks[LM.LEFT_SHOULDER], landmarks[LM.RIGHT_SHOULDER]);
    const hpMid = midpoint(landmarks[LM.LEFT_HIP], landmarks[LM.RIGHT_HIP]);
    const nose = landmarks[LM.NOSE];

    const segColor = (a: number, b: number, alpha: number) => {
      const accA = jointAccuracy.get(a);
      const accB = jointAccuracy.get(b);
      const acc =
        accA !== undefined && accB !== undefined
          ? Math.min(accA, accB)
          : accA !== undefined
            ? accA
            : accB !== undefined
              ? accB
              : overallAccuracy;
      return matchColor(acc, alpha);
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle dark ink outline glow pass (makes limbs pop over terracotta & camera!)
    for (const [a, b] of SKELETON_CONNECTIONS) {
      const la = landmarks[a];
      const lb = landmarks[b];
      if ((la.visibility ?? 1) < 0.25 || (lb.visibility ?? 1) < 0.25) continue;
      const [ax, ay] = toScreen(la);
      const [bx, by] = toScreen(lb);
      ctx.strokeStyle = demoMode ? 'rgba(33, 21, 16, 0.62)' : 'rgba(20, 14, 10, 0.55)';
      ctx.lineWidth = demoMode ? 9.5 : 7.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Spine center thread + delicate head circle
    const [smx, smy] = toScreen(shMid);
    const [hmx, hmy] = toScreen(hpMid);
    const [nx, ny] = toScreen(nose);
    ctx.strokeStyle = matchColor(overallAccuracy, 0.34);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(smx, smy);
    ctx.lineTo(hmx, hmy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Core crisp minimal bone lines
    for (const [a, b] of SKELETON_CONNECTIONS) {
      const la = landmarks[a];
      const lb = landmarks[b];
      if ((la.visibility ?? 1) < 0.25 || (lb.visibility ?? 1) < 0.25) continue;
      const [ax, ay] = toScreen(la);
      const [bx, by] = toScreen(lb);
      ctx.strokeStyle = segColor(a, b, 0.92);
      ctx.lineWidth = demoMode ? 3 : 2.3;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Head halo (subtle, clean silhouette cue)
    const shoulderSpan = Math.hypot(
      toScreen(landmarks[LM.LEFT_SHOULDER])[0] - toScreen(landmarks[LM.RIGHT_SHOULDER])[0],
      toScreen(landmarks[LM.LEFT_SHOULDER])[1] - toScreen(landmarks[LM.RIGHT_SHOULDER])[1],
    );
    const headR = Math.max(13, Math.min(28, shoulderSpan * 0.26));
    ctx.strokeStyle = matchColor(overallAccuracy, demoMode ? 0.85 : 0.6);
    ctx.lineWidth = demoMode ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.arc(nx, ny, headR, 0, Math.PI * 2);
    ctx.stroke();
    if (demoMode) {
      ctx.fillStyle = matchColor(overallAccuracy, 0.08);
      ctx.fill();
    }

    // Clean joint nodes
    for (const idx of KEY_JOINTS) {
      const pt = landmarks[idx];
      if ((pt.visibility ?? 1) < 0.28) continue;
      const [x, y] = toScreen(pt);
      const acc = jointAccuracy.get(idx) ?? overallAccuracy;
      const isWorst = evaluation?.worstMetric?.anchorIndex === idx && !evaluation.inTargetZone;
      const r = isWorst ? 6.2 : 3.6;

      if (isWorst) {
        ctx.fillStyle = matchColor(acc, 0.24);
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#0b0a09';
      ctx.beginPath();
      ctx.arc(x, y, r + 1.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = matchColor(acc, 1);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Directional Movement Arrows showing WHERE to move off-target joints
    if (guide && guide.arrows.length > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.0055);
      for (const arrow of guide.arrows) {
        const [fx, fy] = toScreen(arrow.from);
        const [tx, ty] = toScreen(arrow.to);
        const dx = tx - fx;
        const dy = ty - fy;
        const len = Math.hypot(dx, dy);
        if (len < 16) continue;

        const ux = dx / len;
        const uy = dy / len;
        const startX = fx + ux * 10;
        const startY = fy + uy * 10;
        const endX = tx - ux * 6;
        const endY = ty - uy * 6;
        const col = matchColor(arrow.accuracy, 0.92);

        // Pulsing target landing ring at destination
        ctx.strokeStyle = `rgba(16, 185, 129, ${0.42 + pulse * 0.42})`;
        ctx.fillStyle = `rgba(16, 185, 129, ${0.08 + pulse * 0.1})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(tx, ty, 8 + pulse * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Glowing shaft
        ctx.save();
        ctx.strokeStyle = matchColor(arrow.accuracy, 0.25);
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = -(performance.now() * 0.025);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Crisp arrowhead pointing to target spot
        const headLen = 10;
        const angle = Math.atan2(dy, dx);
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(endX + ux * 4, endY + uy * 4);
        ctx.lineTo(
          endX - headLen * Math.cos(angle - Math.PI / 6),
          endY - headLen * Math.sin(angle - Math.PI / 6),
        );
        ctx.lineTo(
          endX - headLen * Math.cos(angle + Math.PI / 6),
          endY - headLen * Math.sin(angle + Math.PI / 6),
        );
        ctx.closePath();
        ctx.fill();

        // Crisp short directional chip (combining angle on primary joint to eliminate overlap)
        if (arrow.shortLabel) {
          const isWorstArrow = evaluation?.worstMetric?.id === arrow.id;
          const chipText =
            isWorstArrow && evaluation?.worstMetric
              ? `${arrow.shortLabel} · ${
                  evaluation.worstMetric.unit === 'deg'
                    ? `${Math.round(evaluation.worstMetric.actual)}° → ${Math.round(evaluation.worstMetric.target)}°`
                    : `${evaluation.worstMetric.actual.toFixed(1)}× → ${evaluation.worstMetric.target.toFixed(1)}×`
                }`
              : arrow.shortLabel;

          const midX = (startX + endX) * 0.5;
          const midY = (startY + endY) * 0.5;
          ctx.font = '600 10.5px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(chipText).width;
          const bw = tw + 16;
          const bh = 22;
          // Offset slightly perpendicular to arrow shaft so label never covers the line
          const perpX = -uy * 22;
          const perpY = ux * 22;
          const lx = Math.max(12, Math.min(width - bw - 12, midX + perpX - bw * 0.5));
          const ly = Math.max(82, Math.min(height - 126, midY + perpY - bh * 0.5));

          ctx.fillStyle = '#211510';
          ctx.strokeStyle = '#f1e4c3';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(lx, ly, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#f1e4c3';
          ctx.textBaseline = 'middle';
          ctx.fillText(chipText, lx + 8, ly + bh * 0.5 + 0.5);
        }
        ctx.restore();
      }
    }

    // Single whisper-quiet angle callout on the worst off-target joint (only if not already shown inside an arrow pill)
    const worstInArrow =
      Boolean(guide && evaluation?.worstMetric && guide.arrows.some((a) => a.id === evaluation.worstMetric?.id));
    if (
      !worstInArrow &&
      evaluation &&
      evaluation.worstMetric &&
      !evaluation.inTargetZone &&
      (!framing || framing.ready)
    ) {
      const m = evaluation.worstMetric;
      const pt = landmarks[m.anchorIndex];
      if (pt && (pt.visibility ?? 1) > 0.3) {
        const [x, y] = toScreen(pt);
        const text =
          m.unit === 'deg'
            ? `${Math.round(m.actual)}° → ${Math.round(m.target)}°`
            : `${m.actual.toFixed(1)}× → ${m.target.toFixed(1)}×`;
        ctx.font = '500 12px Inter, system-ui, sans-serif';
        const textW = ctx.measureText(text).width;
        const boxW = textW + 16;
        const boxH = 26;
        const shiftRight = x < width * 0.58;
        const bx = Math.max(12, Math.min(width - boxW - 12, shiftRight ? x + 16 : x - boxW - 16));
        const by = Math.max(76, Math.min(height - 130, y - boxH * 0.5));

        ctx.fillStyle = '#211510';
        ctx.strokeStyle = '#f1e4c3';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f1e4c3';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + 8, by + boxH * 0.5 + 0.5);
      }
    }

    // Circular Hold Timer centered near torso when holding target zone
    if (holdProgress > 0.02 && (!framing || framing.ready)) {
      const cx = (smx + hmx) * 0.5;
      const cy = (smy + hmy) * 0.5;
      const radius = Math.max(46, Math.min(72, Math.min(width, height) * 0.11));

      ctx.strokeStyle = 'rgba(33, 21, 16, 0.45)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#f1e4c3';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#3ad197';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        radius,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, holdProgress),
      );
      ctx.stroke();

      ctx.font = '700 13px "Barlow Condensed", Inter, sans-serif';
      ctx.fillStyle = '#f1e4c3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.min(100, Math.round(holdProgress * 100))}%`, cx, cy - radius - 14);
      ctx.textAlign = 'left';
    }
  }, [landmarks, evaluation, framing, holdProgress, mirrored, demoMode, showGuide, videoWidth, videoHeight]);

  return <canvas ref={canvasRef} className="pose-canvas" aria-hidden="true" />;
}
