import { useEffect, useRef } from 'react';

interface SkydiveCanvasProps {
  /** 1.0 = top (10,000 ft), 0.0 = touchdown (0 ft) */
  altitudeRatio: number;
  /** 'falling' | 'warning' | 'landed' | 'crashed' */
  phase: 'falling' | 'warning' | 'landed' | 'crashed';
  /** Brief flash trigger when a checkpoint is crushed */
  celebrateKey: number;
  /** Optional floating burst label (e.g. "+90 XP · ×2") */
  burstText?: string;
  /** Live descent speed multiplier (1 = cruise, 2.2 = warning) */
  speedMultiplier?: number;
}

interface FloatingBurst {
  text: string;
  x: number;
  y: number;
  life: number;
  color: string;
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
  alpha: number;
}

/**
 * Vintage Indian risograph skydive canvas:
 * burnt-terracotta sky, rising khadi-cream clouds, Mughal tapestry horizon,
 * brass altimeter ring, Kili bird jumpmaster medallion, and emerald parachute canopy.
 */
export function SkydiveCanvas({
  altitudeRatio,
  phase,
  celebrateKey,
  burstText,
  speedMultiplier = 1,
}: SkydiveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mascotRef = useRef<HTMLImageElement | null>(null);
  const tapestryRef = useRef<HTMLImageElement | null>(null);
  const ratioRef = useRef(altitudeRatio);
  const phaseRef = useRef(phase);
  const flashRef = useRef(0);
  const shakeRef = useRef(0);
  const speedMulRef = useRef(speedMultiplier);
  const burstsRef = useRef<FloatingBurst[]>([]);

  ratioRef.current = altitudeRatio;
  phaseRef.current = phase;
  speedMulRef.current = speedMultiplier;

  useEffect(() => {
    if (celebrateKey > 0) {
      flashRef.current = 1;
      shakeRef.current = 1;
      burstsRef.current.push({
        text: burstText || '+80 XP',
        x: (Math.random() - 0.5) * 44,
        y: -58,
        life: 1,
        color: '#3ad197',
      });
    }
  }, [celebrateKey, burstText]);

  useEffect(() => {
    const mascot = new Image();
    mascot.src = '/assets/kili-mascot.jpg';
    mascot.onload = () => {
      mascotRef.current = mascot;
    };

    const tap = new Image();
    tap.src = '/assets/tapestry-bg.jpg';
    tap.onload = () => {
      tapestryRef.current = tap;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const clouds: Cloud[] = Array.from({ length: 10 }, (_, i) => ({
      x: ((i * 0.23 + 0.08) % 0.92) + 0.04,
      y: (i * 0.13) % 1.1,
      scale: 0.55 + (i % 4) * 0.24,
      speed: 0.18 + (i % 3) * 0.12,
      alpha: 0.14 + (i % 3) * 0.07,
    }));

    const streaks = Array.from({ length: 16 }, (_, i) => ({
      x: ((i * 0.19 + 0.03) % 0.94) + 0.03,
      y: Math.random(),
      len: 26 + (i % 5) * 14,
      speed: 0.65 + (i % 4) * 0.25,
    }));

    let rafId = 0;
    let last = performance.now();

    const drawCloud = (cx: number, cy: number, s: number, alpha: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.fillStyle = `rgba(241, 228, 195, ${alpha})`;
      ctx.strokeStyle = `rgba(33, 21, 16, ${alpha * 0.55})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-48, 12);
      ctx.quadraticCurveTo(-56, -8, -32, -10);
      ctx.quadraticCurveTo(-24, -30, 0, -24);
      ctx.quadraticCurveTo(22, -32, 34, -10);
      ctx.quadraticCurveTo(56, -8, 48, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    const drawParachute = (cx: number, cy: number, openProgress: number) => {
      if (openProgress <= 0.02) return;
      ctx.save();
      ctx.translate(cx, cy - 58 * openProgress);
      ctx.scale(openProgress, openProgress);

      // Suspension lines
      ctx.strokeStyle = 'rgba(241, 228, 195, 0.78)';
      ctx.lineWidth = 1.3;
      const attachX = [-64, -38, -12, 12, 38, 64];
      for (const ax of attachX) {
        ctx.beginPath();
        ctx.moveTo(ax, 2);
        ctx.lineTo(0, 58);
        ctx.stroke();
      }

      // Vintage scalloped canopy panels (forest emerald + khadi cream)
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#211510';
      const panels = 5;
      const rX = 72;
      const rY = 48;
      for (let i = 0; i < panels; i++) {
        const a1 = Math.PI + (i / panels) * Math.PI;
        const a2 = Math.PI + ((i + 1) / panels) * Math.PI;
        ctx.fillStyle = i % 2 === 0 ? '#243e31' : '#f1e4c3';
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.ellipse(0, 2, rX, rY, 0, a1, a2, false);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) {
        rafId = window.requestAnimationFrame(frame);
        return;
      }
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      // Micro screen-shake juice on checkpoint lock-in
      let shakeX = 0;
      let shakeY = 0;
      if (shakeRef.current > 0) {
        shakeRef.current = Math.max(0, shakeRef.current - dt * 4.5);
        const mag = shakeRef.current * 5;
        shakeX = (Math.random() - 0.5) * mag;
        shakeY = (Math.random() - 0.5) * mag;
      }

      ctx.setTransform(dpr, 0, 0, dpr, shakeX * dpr, shakeY * dpr);

      const alt = Math.max(0, Math.min(1, ratioRef.current));
      const p = phaseRef.current;
      const isLanded = p === 'landed';
      const isWarning = p === 'warning' || p === 'crashed';
      const speedMult = isLanded ? 0.12 : (isWarning ? 1.55 : 0.85 + (1 - alt) * 0.65) * speedMulRef.current;

      // Sky gradient shifts brighter amber/terracotta -> deep dusk crimson near ground
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      if (isWarning) {
        sky.addColorStop(0, '#7c181d');
        sky.addColorStop(0.55, '#a83118');
        sky.addColorStop(1, '#3e120a');
      } else if (isLanded) {
        sky.addColorStop(0, '#243e31');
        sky.addColorStop(0.55, '#a8441e');
        sky.addColorStop(1, '#63200c');
      } else {
        sky.addColorStop(0, alt > 0.5 ? '#a53a16' : '#822810');
        sky.addColorStop(0.55, '#c85022');
        sky.addColorStop(1, '#5d1d0b');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Subtle rising Mughal tapestry ground as you drop below 4,000 ft!
      const groundVisibility = isLanded ? 1 : Math.max(0, (0.42 - alt) / 0.42);
      if (groundVisibility > 0 && tapestryRef.current) {
        const groundH = Math.min(h * 0.34, h * 0.08 + groundVisibility * h * 0.24);
        const gy = h - groundH;
        ctx.save();
        ctx.globalAlpha = 0.25 + groundVisibility * 0.55;
        ctx.drawImage(tapestryRef.current, 0, gy, w, groundH + 20);
        const topFade = ctx.createLinearGradient(0, gy, 0, gy + 54);
        topFade.addColorStop(0, 'rgba(93, 29, 11, 1)');
        topFade.addColorStop(1, 'rgba(93, 29, 11, 0)');
        ctx.fillStyle = topFade;
        ctx.fillRect(0, gy, w, 54);
        ctx.restore();
      }

      // Drifting khadi-cream clouds rising upward
      for (const c of clouds) {
        c.y -= c.speed * speedMult * dt;
        if (c.y < -0.15) {
          c.y = 1.15;
          c.x = 0.08 + Math.random() * 0.84;
        }
        drawCloud(c.x * w, c.y * h, c.scale, c.alpha);
      }

      // Crisp upward wind speed lines during freefall
      if (!isLanded) {
        ctx.strokeStyle = isWarning ? 'rgba(243, 192, 79, 0.32)' : 'rgba(241, 228, 195, 0.18)';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        for (const s of streaks) {
          s.y -= s.speed * speedMult * dt;
          if (s.y < -0.12) {
            s.y = 1.12;
            s.x = 0.04 + Math.random() * 0.92;
          }
          const sx = s.x * w;
          const sy = s.y * h;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, sy + s.len * (0.7 + speedMult * 0.4));
          ctx.stroke();
        }
      }

      // Subtle retro-futuristic ISRO / orbital altitude ladder ticks along side edges
      if (w >= 460) {
        ctx.save();
        ctx.strokeStyle = 'rgba(241, 228, 195, 0.22)';
        ctx.fillStyle = 'rgba(241, 228, 195, 0.5)';
        ctx.font = '700 10px "Barlow Condensed", sans-serif';
        const scrollOffset = ((1 - alt) * 900) % 28;
        for (let y = 96; y < h - 96; y += 28) {
          const yy = y - scrollOffset;
          if (yy < 92 || yy > h - 96) continue;
          const major = Math.round(y / 28) % 3 === 0;
          const tickLen = major ? 18 : 9;
          ctx.lineWidth = major ? 1.6 : 1;
          // Left ladder
          ctx.beginPath();
          ctx.moveTo(14, yy);
          ctx.lineTo(14 + tickLen, yy);
          ctx.stroke();
          // Right ladder
          ctx.beginPath();
          ctx.moveTo(w - 14, yy);
          ctx.lineTo(w - 14 - tickLen, yy);
          ctx.stroke();
        }
        const mach = isLanded ? '0.00' : (0.18 + (1 - alt) * 0.28 * speedMulRef.current).toFixed(2);
        ctx.textAlign = 'left';
        ctx.fillText(`MACH ${mach}`, 16, h * 0.5);
        ctx.textAlign = 'right';
        ctx.fillText(isLanded ? 'CHUTE OK' : isWarning ? 'DRAG ALERT' : 'ORBIT LOCK', w - 16, h * 0.5);
        ctx.restore();
      }

      // Center Kili Jumpmaster medallion + dashed brass altimeter ring
      const cx = w * 0.5;
      const swayX = Math.sin(now * (isLanded ? 0.0014 : 0.0032)) * (isLanded ? 12 : 7);
      const bobY = Math.cos(now * (isLanded ? 0.0018 : 0.0041)) * (isLanded ? 6 : 8);
      const mx = cx + swayX;
      // Lift higher on Safe Landing so full parachute + Kili shine cleanly above debrief card!
      const my = h * (isLanded ? 0.34 : 0.36) + bobY;

      // Checkpoint flash pulse
      if (flashRef.current > 0) {
        flashRef.current = Math.max(0, flashRef.current - dt * 1.4);
        ctx.strokeStyle = `rgba(58, 209, 151, ${flashRef.current * 0.8})`;
        ctx.lineWidth = 6 * flashRef.current;
        ctx.beginPath();
        ctx.arc(mx, my, 68 + (1 - flashRef.current) * 95, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Parachute deploys cleanly on Safe Landing
      if (isLanded) {
        drawParachute(mx, my, 1);
      }

      // Dashed outer brass altimeter arc showing remaining altitude visually
      const ringR = Math.min(w, h) < 520 ? 64 : 78;
      ctx.strokeStyle = 'rgba(241, 228, 195, 0.22)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(mx, my, ringR + 12, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = isLanded ? '#3ad197' : isWarning ? '#f3c04f' : '#f1e4c3';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(mx, my, ringR + 12, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * (isLanded ? 1 : alt));
      ctx.stroke();

      // Kili bird mascot circular risograph medallion
      const tilt = isLanded ? Math.sin(now * 0.0014) * 0.08 : Math.sin(now * 0.0038) * 0.09;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(tilt);

      ctx.fillStyle = '#211510';
      ctx.beginPath();
      ctx.arc(0, 4, ringR + 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      if (mascotRef.current) {
        ctx.drawImage(mascotRef.current, -ringR, -ringR, ringR * 2, ringR * 2);
      } else {
        ctx.fillStyle = '#b8441e';
        ctx.fillRect(-ringR, -ringR, ringR * 2, ringR * 2);
      }
      ctx.restore();

      ctx.strokeStyle = isLanded ? '#3ad197' : isWarning ? '#f3c04f' : '#f1e4c3';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();

      // Floating "+XP / COMBO" dopamine bursts above Kili medallion
      if (burstsRef.current.length > 0) {
        const nextBursts: FloatingBurst[] = [];
        ctx.save();
        ctx.font = '800 18px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        for (const b of burstsRef.current) {
          b.life -= dt * 0.72;
          b.y -= dt * 52;
          if (b.life > 0) {
            ctx.globalAlpha = Math.max(0, Math.min(1, b.life * 1.4));
            ctx.fillStyle = '#211510';
            ctx.fillText(b.text, mx + b.x + 1.5, my + b.y + 1.5);
            ctx.fillStyle = b.color;
            ctx.fillText(b.text, mx + b.x, my + b.y);
            nextBursts.push(b);
          }
        }
        ctx.restore();
        burstsRef.current = nextBursts;
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="skydive-canvas" aria-hidden="true" />;
}
