"use client";

import React, { useEffect, useRef } from "react";
import { scrollState } from "../three/scrollState";
import { useSceneStore } from "../three/useSceneStore";
import { SHOWROOM_CHAPTERS } from "../chapters/chapters.config";

/**
 * Lightweight 60fps 2D Canvas Showroom Walkthrough for mobile/low-power devices.
 * Reads scrollState.t inside rAF (0 React re-renders, zero large image sequence downloads)
 * and renders the top 55dvh viewport seamlessly behind bottom-sheet chapter cards.
 */
export const MobileSequence: React.FC = () => {
  const tier = useSceneStore((s) => s.tier);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (tier !== "mobile") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || Math.round(window.innerHeight * 0.56);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (timeMs: number) => {
      const t = scrollState.t;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || Math.round(window.innerHeight * 0.56);
      const cx = w / 2;
      const cy = h * 0.44;
      const activeIdx = Math.min(
        SHOWROOM_CHAPTERS.length - 1,
        Math.floor(t * (SHOWROOM_CHAPTERS.length + 0.5))
      );

      // 1. Charcoal low-key background & golden-hour focal pool
      const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.max(w, h) * 0.72);
      grad.addColorStop(0, activeIdx % 2 === 1 ? "rgba(15,61,46,0.48)" : "rgba(200,164,92,0.22)");
      grad.addColorStop(1, "#0B0B0C");
      ctx.fillStyle = "#0B0B0C";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 2. Depth corridor floor perspective lines moving continuously down -Z
      ctx.strokeStyle = "rgba(200, 164, 92, 0.28)";
      ctx.lineWidth = 1;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 20, cy + 16);
        ctx.lineTo(cx + i * 115, h + 10);
        ctx.stroke();
      }

      // Depth rings pulsing past camera as scroll progresses
      const depthPhase = (t * 14) % 1;
      for (let r = 0; r < 4; r++) {
        const p = (r + (1 - depthPhase)) / 4;
        const radiusW = 55 + p * (w * 0.44);
        const radiusH = 26 + p * (h * 0.34);
        ctx.strokeStyle = `rgba(244, 233, 216, ${0.14 * (1 - p)})`;
        ctx.strokeRect(cx - radiusW, cy - radiusH * 0.6, radiusW * 2, radiusH * 1.25);
      }

      // 3. Chapter architectural focal motif
      const pulse = Math.sin(timeMs * 0.0025) * 4;
      ctx.save();
      ctx.translate(cx, cy + pulse);
      ctx.strokeStyle = "#C8A45C";
      ctx.fillStyle = "rgba(200, 164, 92, 0.14)";
      ctx.lineWidth = 1.6;

      if (activeIdx === 0) {
        // Golden showroom entrance vitrine plinth + solitaire prism + twin gold collars
        const spotlight = ctx.createRadialGradient(0, -18, 4, 0, -18, 92);
        spotlight.addColorStop(0, "rgba(244, 233, 216, 0.35)");
        spotlight.addColorStop(0.5, "rgba(200, 164, 92, 0.16)");
        spotlight.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = spotlight;
        ctx.beginPath();
        ctx.arc(0, -18, 92, 0, Math.PI * 2);
        ctx.fill();

        // Pedestal base
        ctx.fillStyle = "rgba(15, 61, 46, 0.85)";
        ctx.fillRect(-52, 26, 104, 22);
        ctx.strokeStyle = "#C8A45C";
        ctx.strokeRect(-52, 26, 104, 22);

        // Choker gold collar rings
        ctx.beginPath();
        ctx.ellipse(0, 6, 36, 14, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 14, 26, 9, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Faceted Diamond Solitaire Prism
        ctx.fillStyle = "rgba(255, 252, 242, 0.9)";
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.lineTo(22, -24);
        ctx.lineTo(0, 0);
        ctx.lineTo(-22, -24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (activeIdx === 1) {
        // Counter glass top + rotating tag
        ctx.fillRect(-85, 6, 170, 26);
        ctx.strokeRect(-85, 6, 170, 26);
        ctx.strokeStyle = "#F4E9D8";
        ctx.strokeRect(-26, -34, 52, 32);
      } else if (activeIdx === 2) {
        // Vault circular door + green laser sweep
        ctx.beginPath();
        ctx.arc(0, -4, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#4ADE80";
        const beamY = Math.sin(timeMs * 0.004) * 30;
        ctx.beginPath();
        ctx.moveTo(-58, beamY);
        ctx.lineTo(58, beamY);
        ctx.stroke();
      } else if (activeIdx === 3) {
        // Karigar tula balance scale
        const tilt = Math.sin(timeMs * 0.002) * 0.1;
        ctx.rotate(tilt);
        ctx.beginPath();
        ctx.moveTo(-64, -10);
        ctx.lineTo(64, -10);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-56, 16, 16, 0, Math.PI);
        ctx.arc(56, 16, 16, 0, Math.PI);
        ctx.stroke();
      } else if (activeIdx === 4) {
        // Girvi locker packet + emerald seal
        ctx.strokeRect(-54, -40, 108, 74);
        ctx.fillStyle = "rgba(25, 122, 86, 0.32)";
        ctx.fillRect(-26, -16, 52, 30);
      } else if (activeIdx === 5) {
        // Back office balanced left/right journal lines
        ctx.fillStyle = "rgba(74, 222, 128, 0.35)";
        ctx.fillRect(-66, -12, 54, 14);
        ctx.fillStyle = "rgba(200, 164, 92, 0.35)";
        ctx.fillRect(12, -12, 54, 14);
      } else {
        // Owner's desk dashboard trio panels
        [-58, 0, 58].forEach((ox, idx) => {
          ctx.strokeStyle = idx === 1 ? "#4ADE80" : "#C8A45C";
          ctx.strokeRect(ox - 22, -32, 44, 58);
        });
      }
      ctx.restore();

      // Current zone pill indicator
      const ch = SHOWROOM_CHAPTERS[activeIdx];
      ctx.fillStyle = "rgba(200, 164, 92, 0.85)";
      ctx.font = "600 10px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(ch.eyebrow.toUpperCase(), cx, 26);

      rafId = window.requestAnimationFrame(drawFrame);
    };

    resize();
    rafId = window.requestAnimationFrame(drawFrame);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      window.cancelAnimationFrame(rafId);
    };
  }, [tier]);

  if (tier !== "mobile") return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-16 left-0 right-0 h-[55dvh] z-0 pointer-events-none bg-[#0B0B0C]"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
