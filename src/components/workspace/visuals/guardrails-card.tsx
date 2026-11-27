"use client";

import React from "react";
import { Ban, CheckCircle2, AlertTriangle } from "lucide-react";
import type {
  GuardrailMetric,
  PortfolioGuardrailsVisual,
} from "@/core/domain/visuals";
import { cn, formatCurrency } from "@/lib/cn";

export function GuardrailBars({
  metrics,
  compact = false,
}: {
  metrics: GuardrailMetric[];
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid gap-2.5",
        compact ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-4"
      )}
    >
      {metrics.map((m) => {
        const fillPct =
          m.status === "excluded"
            ? 0
            : m.direction === "min"
              ? Math.min(100, (m.currentValue / Math.max(1, m.limitValue * 1.5)) * 100)
              : Math.min(100, (m.currentValue / Math.max(1, m.limitValue)) * 100);

        const barColor =
          m.status === "breach"
            ? "bg-red-600 dark:bg-red-500"
            : m.status === "near"
              ? "bg-amber-500"
              : m.status === "excluded"
                ? "bg-muted-ink/30"
                : "bg-emerald-600 dark:bg-emerald-500";

        const badgeColor =
          m.status === "breach"
            ? "text-red-700 dark:text-red-300"
            : m.status === "near"
              ? "text-amber-700 dark:text-amber-300"
              : m.status === "excluded"
                ? "text-muted-ink"
                : "text-emerald-700 dark:text-emerald-300";

        return (
          <div
            key={m.id}
            className="rounded-lg border border-rule/80 bg-linen/25 px-2.5 py-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="font-medium text-ink truncate">{m.label}</span>
              {m.status === "excluded" ? (
                <Ban className="h-3 w-3 shrink-0 text-muted-ink" />
              ) : m.status === "ok" ? (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className={cn("h-3 w-3 shrink-0", badgeColor)} />
              )}
            </div>

            <div className="h-1.5 w-full rounded-full bg-linen overflow-hidden">
              <div
                className={cn("h-full rounded-full transition-all", barColor)}
                style={{ width: `${m.status === "excluded" ? 0 : Math.max(4, fillPct)}%` }}
              />
            </div>

            <div className={cn("font-mono text-[10px] tabular-nums", badgeColor)}>
              {m.detail}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PortfolioGuardrailsCard({
  data,
}: {
  data: PortfolioGuardrailsVisual;
}) {
  const imp = data.impactSummary;

  return (
    <div className="rounded-xl border border-rule bg-paper p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
          Mandate Guardrails · {data.investorName}
        </div>
        {imp && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            <span
              className={cn(
                "rounded-md border px-2 py-0.5 font-medium",
                imp.dollarImpactUsd < 0
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              )}
            >
              {imp.symbol} P&amp;L:{" "}
              {imp.dollarImpactUsd >= 0 ? "+" : "-"}
              {formatCurrency(Math.abs(imp.dollarImpactUsd))} (
              {imp.portfolioImpactPct >= 0 ? "+" : ""}
              {imp.portfolioImpactPct}% total)
            </span>
            <span className="rounded-md border border-rule bg-linen/50 px-2 py-0.5 text-ink">
              Investable Cash: {formatCurrency(imp.dipBuyHeadroomUsd)}
            </span>
          </div>
        )}
      </div>

      <GuardrailBars metrics={data.metrics} />
    </div>
  );
}
