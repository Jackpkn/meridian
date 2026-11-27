"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { DecisionGatesVisual } from "@/core/domain/visuals";
import { cn, formatCurrency } from "@/lib/cn";

export function DecisionGatesCard({ data }: { data: DecisionGatesVisual }) {
  const verdictTone =
    data.finalDecision === "Consider"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
      : data.finalDecision === "Hold / Monitor"
        ? "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300"
        : "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300";

  const sizing = data.positionSizing;

  return (
    <div className="rounded-xl border border-rule bg-paper p-3.5 space-y-3 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-ink">
            5-Gate Decision · {data.symbol}
          </span>
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
              verdictTone
            )}
          >
            {data.finalDecision}
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-ink tabular-nums">
          Research Score:{" "}
          <strong className="text-ink">{data.compositeResearchScore}/100</strong>
        </span>
      </div>

      {/* 5 Sequential Gate Strip */}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
        {data.gates.map((g) => {
          const Icon =
            g.status === "pass"
              ? CheckCircle2
              : g.status === "caution"
                ? AlertTriangle
                : XCircle;
          const tone =
            g.status === "pass"
              ? "border-emerald-500/25 bg-emerald-500/6 text-emerald-800 dark:text-emerald-300"
              : g.status === "caution"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300";
          return (
            <div
              key={g.gateId}
              title={g.reason}
              className={cn("rounded-lg border px-2.5 py-2 space-y-0.5", tone)}
            >
              <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-medium">
                <span>G{g.gateNumber}</span>
                <Icon className="h-3.5 w-3.5 shrink-0" />
              </div>
              <div className="text-[11px] font-medium text-ink truncate">
                {g.label}
              </div>
              <div className="text-[10px] text-muted-ink line-clamp-2 leading-snug">
                {g.reason}
              </div>
            </div>
          );
        })}
      </div>

      {/* Constrained Risk-Budget Position Sizing */}
      <div className="rounded-lg border border-rule/80 bg-linen/30 px-3 py-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
          <span className="uppercase tracking-wider text-muted-ink">
            Risk-Budget Position Sizing
          </span>
          <span className="text-ink font-medium tabular-nums">
            Max Safe: {formatCurrency(sizing.maxSafeAmountUsd)}{" "}
            <span className="text-muted-ink font-normal">
              (Proposed {formatCurrency(sizing.proposedAmountUsd)})
            </span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-ink">
          <span>
            <strong className="text-ink">Binding Constraint:</strong>{" "}
            {sizing.bindingConstraint}
          </span>
          <span>
            <strong className="text-ink">Entry:</strong>{" "}
            {sizing.entryStrategy === "staged_tranches"
              ? `${sizing.recommendedTranches} staged tranches (~${formatCurrency(sizing.trancheSizeUsd)} each)`
              : sizing.entryStrategy === "lump_sum"
                ? "Single tranche fits guardrails"
                : "Do not enter"}
          </span>
        </div>
        {data.taxAndCostImpact && (
          <div className="border-t border-rule/60 pt-1.5 font-mono text-[10.5px] text-muted-ink">
            <span className="font-medium text-ink">Layer 9 Tax &amp; Cost: </span>
            <span>{data.taxAndCostImpact.summary}</span>
            {data.taxAndCostImpact.washSaleWarning && (
              <div className="mt-1 text-amber-800 dark:text-amber-300">
                {data.taxAndCostImpact.washSaleWarning}
              </div>
            )}
          </div>
        )}
        {data.preferredAlternativeSummary && (
          <div className="border-t border-rule/60 pt-1.5 text-[11px] text-amber-800 dark:text-amber-300">
            <strong className="font-medium">Opportunity Cost: </strong>
            {data.preferredAlternativeSummary}
          </div>
        )}
      </div>
    </div>
  );
}
