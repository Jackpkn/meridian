"use client";

import React from "react";
import type { AttributionWaterfallVisual } from "@/core/domain/visuals";
import { cn } from "@/lib/cn";

interface AttributionChartCardProps {
  data: AttributionWaterfallVisual;
}

export function AttributionChartCard({ data }: AttributionChartCardProps) {
  if (data.bars.length === 0) return null;

  const maxAbs = Math.max(
    1,
    ...data.bars.map((b) => Math.abs(b.contributionPct))
  );

  return (
    <div className="rounded-xl border border-rule bg-paper p-3.5 space-y-2.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-ink">
              Driver Attribution · {data.targetSymbol}
            </span>
            <span className="rounded-full border border-rule bg-linen px-1.5 py-0.5 font-mono text-[10px] text-muted-ink">
              R² {data.rSquared.toFixed(2)}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-muted-ink">
            Actual {data.actualReturnPct >= 0 ? "+" : ""}
            {data.actualReturnPct}% · Explained{" "}
            {data.totalExplainedReturnPct >= 0 ? "+" : ""}
            {data.totalExplainedReturnPct}% · Residual{" "}
            {data.unexplainedResidualPct >= 0 ? "+" : ""}
            {data.unexplainedResidualPct}%
          </div>
        </div>
      </div>

      {/* Diverging Horizontal Bar Chart */}
      <div className="space-y-2 pt-0.5">
        {data.bars.map((bar) => {
          const pctWidth = Math.min(
            100,
            (Math.abs(bar.contributionPct) / maxAbs) * 100
          );
          const isNeg = bar.contributionPct < 0;

          const barTone = bar.isResidual
            ? "bg-amber-500/75 dark:bg-amber-400/75"
            : isNeg
              ? bar.significant
                ? "bg-rose-600 dark:bg-rose-500"
                : "bg-rose-400/45 dark:bg-rose-400/35"
              : bar.significant
                ? "bg-emerald-600 dark:bg-emerald-500"
                : "bg-emerald-400/45 dark:bg-emerald-400/35";

          return (
            <div key={bar.id} className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span
                  className={cn(
                    "truncate",
                    bar.isResidual
                      ? "font-medium text-amber-800 dark:text-amber-300"
                      : "text-ink"
                  )}
                  title={bar.detail ? `${bar.label} (${bar.detail})` : bar.label}
                >
                  {bar.label}
                  {bar.significant && !bar.isResidual && (
                    <span className="ml-1 font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
                      FDR✓
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "font-mono text-[11px] font-medium tabular-nums shrink-0",
                    bar.isResidual
                      ? "text-amber-800 dark:text-amber-300"
                      : isNeg
                        ? "text-rose-700 dark:text-rose-300"
                        : "text-emerald-700 dark:text-emerald-300"
                  )}
                >
                  {bar.contributionPct >= 0 ? "+" : ""}
                  {bar.contributionPct.toFixed(2)}%
                </span>
              </div>

              {/* Dual-half diverging track centered at 0% */}
              <div className="grid grid-cols-2 items-center h-2.5 rounded-full bg-linen/70 overflow-hidden relative">
                {/* Left half (negative contributions) */}
                <div className="flex justify-end h-full border-r border-ink/20">
                  {isNeg && (
                    <div
                      className={cn("h-full rounded-l-full transition-all", barTone)}
                      style={{ width: `${Math.max(4, pctWidth)}%` }}
                    />
                  )}
                </div>
                {/* Right half (positive contributions) */}
                <div className="flex justify-start h-full">
                  {!isNeg && bar.contributionPct !== 0 && (
                    <div
                      className={cn("h-full rounded-r-full transition-all", barTone)}
                      style={{ width: `${Math.max(4, pctWidth)}%` }}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-rule/70 font-mono text-[9px] text-muted-ink">
        <span>Solid = FDR statistically significant</span>
        <span>Amber = Unexplained residual</span>
      </div>
    </div>
  );
}
