"use client";

import React, { useId, useState } from "react";
import { ExternalLink, TrendingDown, TrendingUp } from "lucide-react";
import type { PriceSparklineVisual } from "@/core/domain/visuals";
import { cn } from "@/lib/cn";

interface PriceSparklineCardProps {
  data: PriceSparklineVisual;
}

function decodeText(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

function formatPrice(val: number, currency: string): string {
  if (!Number.isFinite(val)) return "—";
  const prefix = currency === "USD" ? "$" : `${currency} `;
  return `${prefix}${val >= 1000 ? val.toLocaleString("en-US", { maximumFractionDigits: 0 }) : val.toFixed(2)}`;
}

export function PriceSparklineCard({ data }: PriceSparklineCardProps) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const pts = data.points;
  if (pts.length < 2) return null;

  const width = 380;
  const height = 118;
  const padX = 12;
  const padTop = 14;
  const padBottom = 18;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const closes = pts.map((p) => p.close);
  const minVal = Math.min(...closes);
  const maxVal = Math.max(...closes);
  const span = Math.max(1e-6, maxVal - minVal);

  const xOf = (idx: number) =>
    padX + (idx / Math.max(1, pts.length - 1)) * chartW;
  const yOf = (val: number) =>
    padTop + (1 - (val - minVal) / span) * chartH;

  const lineCoords = pts.map((p, i) => ({
    x: xOf(i),
    y: yOf(p.close),
    ...p,
  }));

  const pathD = lineCoords
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaD = `${pathD} L${lineCoords[lineCoords.length - 1].x.toFixed(1)},${(padTop + chartH).toFixed(1)} L${lineCoords[0].x.toFixed(1)},${(padTop + chartH).toFixed(1)} Z`;

  // Identify local peak and trough indices within plotted points
  let peakIdx = 0;
  let troughIdx = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].close > pts[peakIdx].close) peakIdx = i;
    if (pts[i].close < pts[troughIdx].close) troughIdx = i;
  }

  // Match verified catalyst dates to closest plotted bar index
  const pinnedCatalysts = data.catalysts
    .map((c) => {
      let bestIdx = pts.findIndex((p) => p.date >= c.date);
      if (bestIdx === -1) bestIdx = pts.length - 1;
      return { ...c, idx: bestIdx, x: xOf(bestIdx), y: yOf(pts[bestIdx].close) };
    })
    .slice(0, 3);

  const isDown = data.returnPct < 0;
  const strokeColor = isDown ? "#e11d48" : "#059669";
  const activePoint =
    hoverIdx !== null && lineCoords[hoverIdx]
      ? lineCoords[hoverIdx]
      : lineCoords[lineCoords.length - 1];

  const showDrawdownBand = peakIdx < troughIdx;

  return (
    <div className="rounded-xl border border-rule bg-paper p-3.5 space-y-2.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-ink">
              {data.symbol}
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-medium",
                isDown
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              )}
            >
              {isDown ? (
                <TrendingDown className="h-3 w-3" />
              ) : (
                <TrendingUp className="h-3 w-3" />
              )}
              {data.returnPct >= 0 ? "+" : ""}
              {data.returnPct.toFixed(2)}%
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-muted-ink">
            {data.windowStart} → {data.windowEnd}
          </div>
        </div>

        <div className="text-right font-mono shrink-0">
          <div className="text-xs font-semibold text-ink tabular-nums">
            {formatPrice(activePoint.close, data.currency)}
          </div>
          <div className="text-[10px] text-muted-ink tabular-nums">
            {hoverIdx !== null
              ? activePoint.date
              : `Peak→Trough ${data.peakToTroughPct.toFixed(1)}%`}
          </div>
        </div>
      </div>

      {/* Responsive SVG Sparkline */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`${data.symbol} price trend from ${data.windowStart} to ${data.windowEnd}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.20" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal reference lines */}
          {[0, 0.5, 1].map((frac) => {
            const y = padTop + frac * chartH;
            return (
              <line
                key={frac}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="currentColor"
                className="text-rule/70"
                strokeDasharray="2 3"
                strokeWidth={0.8}
              />
            );
          })}

          {/* Shaded Peak-to-Trough Drawdown Zone */}
          {showDrawdownBand && (
            <rect
              x={lineCoords[peakIdx].x}
              y={padTop}
              width={Math.max(2, lineCoords[troughIdx].x - lineCoords[peakIdx].x)}
              height={chartH}
              fill="#e11d48"
              fillOpacity={0.06}
              rx={2}
            />
          )}

          {/* Area & Price Curve */}
          <path d={areaD} fill={`url(#${gradId})`} />
          <path
            d={pathD}
            fill="none"
            stroke={strokeColor}
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Verified Catalyst Vertical Pins */}
          {pinnedCatalysts.map((c, idx) => (
            <g key={`${c.date}_${idx}`}>
              <line
                x1={c.x}
                y1={padTop}
                x2={c.x}
                y2={padTop + chartH}
                stroke="#d97706"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={c.x}
                cy={c.y}
                r={3.5}
                fill="#d97706"
                stroke="var(--background, #fff)"
                strokeWidth={1.2}
              />
            </g>
          ))}

          {/* Peak & Trough Markers */}
          <circle
            cx={lineCoords[peakIdx].x}
            cy={lineCoords[peakIdx].y}
            r={2.5}
            fill="#059669"
          />
          <circle
            cx={lineCoords[troughIdx].x}
            cy={lineCoords[troughIdx].y}
            r={2.5}
            fill="#e11d48"
          />

          {/* Hover crosshair & dot */}
          {hoverIdx !== null && lineCoords[hoverIdx] && (
            <g>
              <line
                x1={lineCoords[hoverIdx].x}
                y1={padTop}
                x2={lineCoords[hoverIdx].x}
                y2={padTop + chartH}
                stroke="currentColor"
                className="text-muted-ink/60"
                strokeWidth={1}
              />
              <circle
                cx={lineCoords[hoverIdx].x}
                cy={lineCoords[hoverIdx].y}
                r={3.5}
                fill={strokeColor}
              />
            </g>
          )}

          {/* Invisible hover hit targets */}
          {lineCoords.map((p, i) => {
            const sliceW = chartW / Math.max(1, lineCoords.length - 1);
            return (
              <rect
                key={p.date}
                x={Math.max(0, p.x - sliceW / 2)}
                y={0}
                width={Math.max(8, sliceW)}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}

          {/* Axis Min/Max Labels */}
          <text
            x={padX}
            y={height - 3}
            className="fill-muted-ink font-mono text-[9px]"
          >
            {pts[0].date.slice(5)}
          </text>
          <text
            x={width - padX}
            y={height - 3}
            textAnchor="end"
            className="fill-muted-ink font-mono text-[9px]"
          >
            {pts[pts.length - 1].date.slice(5)}
          </text>
        </svg>
      </div>

      {/* Verified Catalyst Legend */}
      {pinnedCatalysts.length > 0 && (
        <div className="space-y-1 border-t border-rule/70 pt-2">
          <div className="font-mono text-[9px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
            Pinned Primary Releases
          </div>
          {pinnedCatalysts.map((c, idx) => (
            <a
              key={`${c.url}_${idx}`}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 text-[11px] text-ink/90 hover:text-ink group"
            >
              <span className="truncate">
                <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300 mr-1.5">
                  ● {c.date.slice(5)}
                </span>
                {decodeText(c.title)}
              </span>
              <ExternalLink className="h-3 w-3 shrink-0 text-muted-ink group-hover:text-ink" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
