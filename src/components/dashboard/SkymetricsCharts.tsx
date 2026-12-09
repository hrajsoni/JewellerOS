"use client";

import React, { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { ZAJNO_EASE, AnimatedNumber, DeltaPill } from "../motion/MotionPrimitives";
import { formatINR } from "../../lib/formatters";

export interface SplinePoint {
  label: string;
  dateLabel: string;
  sales: number;
  returns: number;
}

export const SalesReturnsSplineChart: React.FC<{
  points: SplinePoint[];
  totalSales: number;
  totalReturns: number;
  periodKey: string;
}> = ({ points, totalSales, totalReturns, periodKey }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number>(Math.max(0, points.length - 3));

  const width = 520;
  const height = 165;
  const padX = 14;
  const padTop = 16;
  const padBottom = 18;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const maxVal = useMemo(() => {
    const m = Math.max(...points.map((p) => Math.max(p.sales, p.returns)), 10000);
    return m * 1.18;
  }, [points]);

  const toCoords = (vals: number[]) =>
    vals.map((v, i) => {
      const x = padX + (i / Math.max(1, vals.length - 1)) * plotW;
      const y = padTop + plotH - (v / maxVal) * plotH;
      return { x, y };
    });

  const buildSmoothPath = (coords: { x: number; y: number }[]) => {
    if (coords.length === 0) return "";
    if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
    let d = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  };

  const salesCoords = toCoords(points.map((p) => p.sales));
  const returnsCoords = toCoords(points.map((p) => p.returns));
  const salesPath = buildSmoothPath(salesCoords);
  const returnsPath = buildSmoothPath(returnsCoords);

  const areaPath =
    salesCoords.length > 0
      ? `${salesPath} L ${salesCoords[salesCoords.length - 1].x} ${height - padBottom} L ${salesCoords[0].x} ${height - padBottom} Z`
      : "";

  const activePoint = points[hoveredIdx] || points[0];
  const activeCoord = salesCoords[hoveredIdx] || salesCoords[0];

  return (
    <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] flex flex-col justify-between">
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)] tracking-tight">
            Sales &amp; Old Gold Exchange
          </h3>
          <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Net daily counter billing velocity
          </p>
        </div>

        <div className="flex items-center gap-5">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-brand)]" />
              <span>Total sales</span>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                <AnimatedNumber value={totalSales} formatter={(v) => formatINR(Math.round(v))} />
              </span>
              <DeltaPill value="+14%" positive />
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-tertiary)]" />
              <span>Exchange / Ret.</span>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                <AnimatedNumber value={totalReturns} formatter={(v) => formatINR(Math.round(v))} />
              </span>
              <DeltaPill value="-6%" positive={false} />
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Spline Chart */}
      <div className="relative w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible select-none">
          <defs>
            <linearGradient id="zajnoSalesFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-brand)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--accent-brand)" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal gridlines */}
          {[0.25, 0.5, 0.75, 1].map((t, idx) => {
            const y = padTop + plotH * (1 - t);
            return (
              <line
                key={idx}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
            );
          })}

          {/* Secondary muted line (Returns / Old Gold) */}
          <motion.path
            key={`ret-${periodKey}`}
            d={returnsPath}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="1.75"
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0.3 }}
            animate={{ pathLength: 1, opacity: 0.8 }}
            transition={{ duration: 0.75, ease: ZAJNO_EASE }}
          />

          {/* Area under primary sales spline */}
          <motion.path
            key={`area-${periodKey}`}
            d={areaPath}
            fill="url(#zajnoSalesFill)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.7, ease: ZAJNO_EASE }}
          />

          {/* Primary mint-emerald sales spline */}
          <motion.path
            key={`sales-${periodKey}`}
            d={salesPath}
            fill="none"
            stroke="var(--accent-brand)"
            strokeWidth="2.25"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.85, ease: ZAJNO_EASE }}
          />

          {/* Active vertical guide + glowing dot */}
          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                y1={padTop}
                x2={activeCoord.x}
                y2={height - padBottom}
                stroke="var(--border-strong)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="7"
                fill="var(--accent-brand)"
                fillOpacity="0.22"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="3.5"
                fill="var(--accent-brand)"
                stroke="var(--surface-primary)"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* Invisible hit columns for smooth pointer hover */}
          {points.map((pt, i) => {
            const colW = plotW / Math.max(1, points.length);
            const x = padX + i * colW - colW / 2;
            return (
              <rect
                key={pt.label}
                x={Math.max(0, x)}
                y={0}
                width={colW}
                height={height}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onClick={() => setHoveredIdx(i)}
              />
            );
          })}
        </svg>

        {/* Floating Zajno Callout Tooltip */}
        {activePoint && activeCoord && (
          <motion.div
            key={hoveredIdx}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: ZAJNO_EASE }}
            style={{
              left: `${Math.min(72, Math.max(6, (activeCoord.x / width) * 100))}%`,
            }}
            className="absolute top-2 pointer-events-none px-2.5 py-1.5 rounded-lg bg-[var(--surface-primary)] border border-[var(--border-strong)] shadow-md text-[10px]"
          >
            <div className="text-[var(--text-tertiary)] font-medium">{activePoint.dateLabel}</div>
            <div className="font-semibold text-[var(--text-primary)] num-tabular">
              {formatINR(activePoint.sales)} sales
            </div>
          </motion.div>
        )}

        {/* X-Axis Labels */}
        <div className="flex items-center justify-between px-2 text-[10px] text-[var(--text-tertiary)] mt-1">
          {points.map((pt, i) => (
            <button
              key={pt.label}
              type="button"
              onClick={() => setHoveredIdx(i)}
              className={`px-1 rounded transition-colors ${
                i === hoveredIdx
                  ? "text-[var(--text-primary)] font-semibold bg-[var(--surface-secondary)]"
                  : "hover:text-[var(--text-primary)]"
              }`}
            >
              {pt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export interface ConversionStage {
  label: string;
  count: number;
  pct: number;
  startBar: number;
}

export const SalesConversionFunnelChart: React.FC<{
  conversionRatePct: number;
  stages: ConversionStage[];
  periodKey: string;
}> = ({ conversionRatePct, stages, periodKey }) => {
  // 20 capsule-top columns matching Skymetrics funnel
  const bars = useMemo(() => {
    const heights = [
      98, 95, 92, 88, 84,
      58, 56, 52, 46, 38,
      28, 22, 19, 17, 15,
      14, 13, 12, 12, 11,
    ];
    const highlightIndices = new Set(stages.map((s) => s.startBar));
    return heights.map((h, idx) => ({
      idx,
      heightPct: h,
      isHighlight: highlightIndices.has(idx),
    }));
  }, [stages]);

  return (
    <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)] tracking-tight">
            Showroom Conversion
          </h3>
          <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
            Walk-ins &amp; quotes converted to settled GST bills
          </p>
        </div>

        <div className="text-right">
          <div className="text-[10px] text-[var(--text-tertiary)]">Conversion rate</div>
          <div className="flex items-center justify-end gap-1.5 mt-0.5">
            <span className="text-xl font-semibold text-[var(--text-primary)]">
              <AnimatedNumber value={conversionRatePct} formatter={(v) => `${Math.round(v)}%`} />
            </span>
            <DeltaPill value="+7%" positive />
          </div>
        </div>
      </div>

      {/* 20-Column Capsule Bar Graph */}
      <div className="relative pt-4">
        <div className="flex items-end justify-between gap-1.5 h-32">
          {bars.map((bar) => (
            <div key={bar.idx} className="flex-1 h-full flex items-end">
              <motion.div
                key={`${periodKey}-${bar.idx}`}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{
                  duration: 0.55,
                  delay: bar.idx * 0.02,
                  ease: ZAJNO_EASE,
                }}
                style={{
                  height: `${bar.heightPct}%`,
                  transformOrigin: "bottom",
                }}
                className={`w-full rounded-t-full transition-colors ${
                  bar.isHighlight
                    ? "bg-[var(--accent-brand)]"
                    : "bg-[var(--surface-tertiary)]"
                }`}
              />
            </div>
          ))}
        </div>

        {/* 4 Milestone Callouts Underneath */}
        <div className="grid grid-cols-4 gap-2 pt-3 mt-2 border-t border-[var(--border-subtle)]">
          {stages.map((stage) => (
            <div key={stage.label} className="min-w-0">
              <div className="text-[10px] font-medium text-[var(--text-secondary)] truncate">
                {stage.label}
              </div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-xs font-semibold text-[var(--text-primary)] num-tabular">
                  {stage.count.toLocaleString("en-IN")}
                </span>
                <span className="text-[10px] text-[var(--accent-emerald)] font-medium num-tabular">
                  {stage.pct}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const SessionsArcGauge: React.FC<{
  title: string;
  mainValue: number;
  sublabel: string;
  fillPercent: number;
  footerLeft: string;
  footerRight: string;
  periodKey: string;
}> = ({ title, mainValue, sublabel, fillPercent, footerLeft, footerRight, periodKey }) => {
  const radius = 58;
  const arcLength = Math.PI * radius; // 180-degree semicircle
  const clamped = Math.max(8, Math.min(96, fillPercent));
  const targetOffset = arcLength * (1 - clamped / 100);

  return (
    <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] flex flex-col justify-between h-full">
      <div className="text-sm font-semibold text-[var(--text-primary)] tracking-tight">
        {title}
      </div>

      <div className="relative flex flex-col items-center justify-center my-3">
        <svg viewBox="0 0 150 86" className="w-40 h-24 overflow-visible">
          {/* Gray Track */}
          <path
            d="M 17 74 A 58 58 0 0 1 133 74"
            fill="none"
            stroke="var(--surface-tertiary)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          {/* Mint-Emerald Progress Arc */}
          <motion.path
            key={periodKey}
            d="M 17 74 A 58 58 0 0 1 133 74"
            fill="none"
            stroke="var(--accent-brand)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={arcLength}
            initial={{ strokeDashoffset: arcLength }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 0.9, ease: ZAJNO_EASE }}
          />
        </svg>

        <div className="absolute bottom-1 flex flex-col items-center text-center">
          <span className="text-xl font-semibold text-[var(--text-primary)]">
            <AnimatedNumber value={mainValue} />
          </span>
          <span className="text-[10px] text-[var(--text-tertiary)]">{sublabel}</span>
        </div>
      </div>

      <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px]">
        <span className="text-[var(--text-tertiary)]">{footerLeft}</span>
        <span className="font-semibold text-[var(--text-primary)] num-tabular">{footerRight}</span>
      </div>
    </div>
  );
};

export interface MixSegment {
  label: string;
  valueLabel: string;
  pct: number;
  color: string;
}

export const CategoryMixSegmentBar: React.FC<{
  title: string;
  topMetrics: { label: string; value: string }[];
  segments: MixSegment[];
  periodKey: string;
}> = ({ title, topMetrics, segments, periodKey }) => {
  return (
    <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] flex flex-col justify-between h-full">
      <div>
        <div className="text-sm font-semibold text-[var(--text-primary)] tracking-tight mb-3">
          {title}
        </div>

        {/* Top 4 Mini Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {topMetrics.map((m) => (
            <div key={m.label} className="min-w-0">
              <div className="text-[10px] text-[var(--text-tertiary)] truncate">{m.label}</div>
              <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] num-tabular truncate mt-0.5">
                {m.value}
              </div>
            </div>
          ))}
        </div>

        {/* Thin Segmented Horizontal Capsule Bar */}
        <div className="flex items-center gap-1 w-full h-2 rounded-full overflow-hidden mb-4">
          {segments.map((seg, idx) => (
            <motion.div
              key={`${periodKey}-${seg.label}`}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, seg.pct)}%` }}
              transition={{ duration: 0.7, delay: idx * 0.05, ease: ZAJNO_EASE }}
              style={{ backgroundColor: seg.color }}
              className="h-full rounded-full"
              title={`${seg.label}: ${seg.valueLabel}`}
            />
          ))}
        </div>
      </div>

      {/* 2-Column Legend */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11px]">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              <span className="text-[var(--text-secondary)] truncate">{seg.label}</span>
            </div>
            <span className="font-semibold text-[var(--text-primary)] num-tabular shrink-0">
              {seg.valueLabel}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
