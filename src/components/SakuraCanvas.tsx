import React, { useEffect, useRef } from 'react';
import type { PetalsIntensity, TargetFps } from '../types/app';

interface SakuraCanvasProps {
  intensity: PetalsIntensity;
  targetFps?: TargetFps;
  lightEffects?: boolean;
}

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  phase: number;
  spin: number;
  sway: number;
  shade: string;
  alpha: number;
}

const PETAL_COLORS = ['#f6cdd7', '#f9dce3', '#efb8c6', '#fbe8ec'];

export const SakuraCanvas: React.FC<SakuraCanvasProps> = ({
  intensity,
  targetFps = 60,
  lightEffects = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsRef = useRef<TargetFps>(targetFps);
  const lightRef = useRef<boolean>(lightEffects);

  useEffect(() => {
    fpsRef.current = targetFps;
  }, [targetFps]);

  useEffect(() => {
    lightRef.current = lightEffects;
  }, [lightEffects]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const BASE_H = 720;
    let logicalW = 1280;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        logicalW = Math.max(960, Math.round((BASE_H * rect.width) / rect.height));
        if (canvas.width !== logicalW || canvas.height !== BASE_H) {
          canvas.width = logicalW;
          canvas.height = BASE_H;
        }
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(canvas);

    const count = intensity === 'off' ? 0 : intensity === 'soft' ? 12 : 22;
    const petals: Petal[] = Array.from({ length: count }, () => ({
      x: Math.random() * logicalW,
      y: Math.random() * BASE_H,
      vx: -0.25 - Math.random() * 0.45,
      vy: 0.35 + Math.random() * 0.55,
      size: 5 + Math.random() * 5,
      angle: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.025,
      sway: 0.3 + Math.random() * 0.5,
      shade: PETAL_COLORS[Math.floor(Math.random() * PETAL_COLORS.length)],
      alpha: 0.45 + Math.random() * 0.35,
    }));

    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      const minInterval = 1000 / Math.max(24, fpsRef.current);
      if (now - lastTime < minInterval) return;
      const dt = Math.min(2, (now - lastTime) / 16.67);
      lastTime = now;

      ctx.clearRect(0, 0, logicalW, BASE_H);
      if (petals.length === 0) return;

      const glowScale = lightRef.current ? 1 : 0.72;

      for (const p of petals) {
        p.phase += 0.018 * dt;
        p.x += (p.vx + Math.sin(p.phase) * p.sway) * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;

        if (p.y > BASE_H + 20) {
          p.y = -18;
          p.x = Math.random() * (logicalW + 160);
        }
        if (p.x < -30) {
          p.x = logicalW + 24;
          p.y = Math.random() * BASE_H * 0.7;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.scale(1, 0.55 + 0.35 * Math.abs(Math.sin(p.phase * 1.4)));
        ctx.globalAlpha = p.alpha * glowScale;
        ctx.fillStyle = p.shade;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.6, p.size * 0.85, p.size * 0.65, 0, p.size * 0.85);
        ctx.bezierCurveTo(-p.size * 0.85, p.size * 0.65, -p.size * 0.9, -p.size * 0.6, 0, -p.size);
        ctx.fill();
        ctx.restore();
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [intensity]);

  return <canvas ref={canvasRef} className="sakura-canvas" aria-hidden="true" />;
};
