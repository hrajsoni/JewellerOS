"use client";

import * as THREE from "three";

const textureCache = new Map<string, THREE.CanvasTexture>();

function getOrCreateCanvasTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getInvoiceCardTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture("invoice-card", 512, 384, (ctx, w, h) => {
    ctx.fillStyle = "#F7EFE0";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#C8A45C";
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, w - 24, h - 24);

    ctx.fillStyle = "#0B0B0C";
    ctx.fillRect(26, 28, w - 52, 54);
    ctx.fillStyle = "#C8A45C";
    ctx.font = "bold 22px Georgia, serif";
    ctx.fillText("JEWELBILL · TAX INVOICE", 44, 62);

    ctx.fillStyle = "#1F2937";
    ctx.font = "600 16px sans-serif";
    ctx.fillText("22K Temple Bridal Haram · 24.850 g", 34, 122);
    ctx.fillStyle = "#6B7280";
    ctx.font = "14px monospace";
    ctx.fillText("HSN 711319 · BIS HUID: 9F3A1C", 34, 148);

    ctx.strokeStyle = "#D6C5A3";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(34, 174);
    ctx.lineTo(w - 34, 174);
    ctx.stroke();

    ctx.fillStyle = "#374151";
    ctx.font = "15px sans-serif";
    ctx.fillText("Metal + Making (12%) - Old Gold", 34, 210);
    ctx.fillText("₹2,84,200", w - 120, 210);
    ctx.fillText("CGST 1.5% + SGST 1.5%", 34, 244);
    ctx.fillText("₹8,526", w - 98, 244);

    ctx.fillStyle = "#0F3D2E";
    ctx.fillRect(34, 280, w - 68, 66);
    ctx.fillStyle = "#F4E9D8";
    ctx.font = "bold 22px monospace";
    ctx.fillText("TOTAL  ₹2,92,726", 54, 320);
  });
}

export function getThermalTagTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture("thermal-tag", 512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#F4E9D8";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "#C8A45C";
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    ctx.fillStyle = "#0B0B0C";
    ctx.font = "bold 26px monospace";
    ctx.fillText("HUID: 9F3A1C  ·  22K 916", 34, 58);

    ctx.fillStyle = "#14532D";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("GW: 25.400g   NW: 24.850g", 34, 96);

    // Code-128 style crisp vertical barcode bars
    let x = 36;
    const widths = [6, 3, 9, 4, 3, 7, 4, 8, 3, 5, 10, 3, 4, 8, 4, 3, 7, 5, 3, 9, 4, 6, 3, 8, 5, 4, 7, 3];
    ctx.fillStyle = "#0B0B0C";
    for (let i = 0; i < widths.length && x < w - 50; i++) {
      const bw = widths[i];
      if (i % 2 === 0) {
        ctx.fillRect(x, 122, bw * 2, 82);
      }
      x += bw * 2.2;
    }
    ctx.font = "18px monospace";
    ctx.fillText("JB-RING-22K-00412", 125, 228);
  });
}

export function getSignagePlaqueTexture(): THREE.CanvasTexture {
  return getOrCreateCanvasTexture("signage-plaque", 512, 128, (ctx, w, h) => {
    ctx.fillStyle = "#0B0B0C";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#C8A45C";
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    ctx.fillStyle = "#E9C46A";
    ctx.font = "bold 46px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("JEWELBILL", w / 2, 68);
    ctx.fillStyle = "#F4E9D8";
    ctx.font = "600 16px sans-serif";
    ctx.fillText("SHOWROOM · VAULT · KARIGAR · GIRVI", w / 2, 100);
  });
}

export function getDashboardPanelTexture(
  title: string,
  metric: string,
  sub: string,
  accentColor: string
): THREE.CanvasTexture {
  return getOrCreateCanvasTexture(`dash-${title}`, 512, 340, (ctx, w, h) => {
    ctx.fillStyle = "#0D1017";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    ctx.fillStyle = accentColor;
    ctx.fillRect(28, 30, 120, 6);
    ctx.font = "bold 18px sans-serif";
    ctx.fillText(title.toUpperCase(), 28, 72);

    ctx.fillStyle = "#F4E9D8";
    ctx.font = "bold 54px monospace";
    ctx.fillText(metric, 28, 152);

    ctx.fillStyle = "#9CA3AF";
    ctx.font = "18px sans-serif";
    ctx.fillText(sub, 28, 192);

    // Subtle rising bar graph illustration
    const heights = [42, 64, 52, 86, 74, 104, 96, 120];
    heights.forEach((bh, idx) => {
      ctx.fillStyle = idx === heights.length - 1 ? accentColor : "rgba(244,233,216,0.22)";
      ctx.fillRect(30 + idx * 56, h - 32 - bh * 0.72, 36, bh * 0.72);
    });
  });
}
