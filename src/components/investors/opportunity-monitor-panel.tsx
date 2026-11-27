"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  FileDown,
  Info,
  Radio,
  RefreshCw,
} from "lucide-react";
import type { MonitorAlert } from "@/core/services/opportunity-monitor.service";
import type { LiveTickerQuoteSummary } from "@/app/api/monitor/route";
import { useWorkspace } from "@/components/layout/app-shell";
import { useUiStore } from "@/store/ui-store";
import { cn } from "@/lib/cn";

interface MonitorResponse {
  liveScanned: boolean;
  scannedAt: string;
  scanDurationMs: number;
  scannedQuotes: LiveTickerQuoteSummary[];
  fetchWarnings: string[];
  alertCount: number;
  alerts: MonitorAlert[];
}

export function OpportunityMonitorPanel() {
  const router = useRouter();
  const { investors } = useWorkspace();
  const { setComposerDraft } = useUiStore();
  const [liveMode, setLiveMode] = useState(false);

  const query = useQuery({
    queryKey: ["opportunity-monitor", liveMode],
    queryFn: async () => {
      const res = await fetch(
        liveMode ? `/api/monitor?live=true&t=${Date.now()}` : "/api/monitor",
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Failed to scan portfolio monitor");
      return res.json() as Promise<MonitorResponse>;
    },
  });

  const alerts = query.data?.alerts ?? [];
  const quotes = query.data?.scannedQuotes ?? [];
  const warnings = query.data?.fetchWarnings ?? [];

  const handleInvestigate = (alert: MonitorAlert) => {
    const inv = investors.find((i) => i.profile.investorId === alert.investorId);
    const thread = inv?.threads[0];
    if (!inv || !thread) return;
    setComposerDraft(thread.id, alert.suggestedPrompt);
    router.push(`/investors/${inv.profile.investorId}/threads/${thread.id}`);
  };

  return (
    <section className="rounded-2xl border border-rule bg-paper p-5 space-y-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-wider text-gold">
            <Bell className="h-3.5 w-3.5" />
            <span>Proactive Opportunity &amp; Trigger Monitor</span>
          </div>
          <p className="mt-0.5 text-xs text-muted-ink">
            Threshold-only alerts computed dynamically from live investor holdings,
            ETF look-through rules, and live Yahoo Finance / Binance 30-day market
            bars.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`/api/monitor/digest?live=${liveMode ? "true" : "false"}&format=markdown`}
            title="Download threshold-only Executive Wealth Digest (Markdown)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-rule bg-linen/50 px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/45 hover:bg-accent-soft/50 transition-colors"
          >
            <FileDown className="h-3.5 w-3.5 text-accent" />
            <span>Digest</span>
          </a>
          <button
            type="button"
            disabled={query.isFetching}
            onClick={() => {
              if (!liveMode) {
                setLiveMode(true);
              } else {
                void query.refetch();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rule bg-linen/50 px-3 py-1.5 text-xs font-medium text-ink hover:border-accent/45 hover:bg-accent-soft/50 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={cn(
                "h-3.5 w-3.5 text-accent",
                query.isFetching && "animate-spin"
              )}
            />
            <span>
              {query.isFetching
                ? "Scanning Yahoo & Binance…"
                : liveMode
                  ? "Re-Scan Live Market Data"
                  : "Scan Live Market Triggers"}
            </span>
          </button>
        </div>
      </div>

      {/* Transparent Live Market Scan Proof Strip */}
      {query.data?.liveScanned && quotes.length > 0 && (
        <div className="rounded-xl border border-rule/80 bg-linen/30 px-3.5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-ink">
            <span className="inline-flex items-center gap-1.5 text-accent font-medium">
              <Radio className="h-3 w-3" />
              Live Feed Verified · {quotes.length} holdings scanned in{" "}
              {query.data.scanDurationMs}ms
            </span>
            <span>
              As of {quotes[0]?.windowEnd} ·{" "}
              {new Date(query.data.scannedAt).toLocaleTimeString()}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {quotes.map((q) => {
              const neg = q.returnPct < 0;
              return (
                <span
                  key={q.symbol}
                  title={`${q.provider} (${q.windowStart} → ${q.windowEnd}) · Close $${q.endClose} · Peak→Trough ${q.peakToTroughPct}%`}
                  className="inline-flex items-center gap-1 rounded-md border border-rule bg-paper px-2 py-0.5 font-mono text-[10.5px] tabular-nums"
                >
                  <span className="font-semibold text-ink">{q.symbol}</span>
                  <span
                    className={cn(
                      "font-medium",
                      neg
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    )}
                  >
                    {q.returnPct >= 0 ? "+" : ""}
                    {q.returnPct.toFixed(1)}%
                  </span>
                </span>
              );
            })}
          </div>
          {warnings.length > 0 && (
            <div className="font-mono text-[10px] text-amber-800 dark:text-amber-300">
              Feed notices: {warnings.join(" · ")}
            </div>
          )}
        </div>
      )}

      {alerts.length === 0 ? (
        <div className="rounded-xl border border-rule/80 bg-linen/25 px-4 py-3 text-xs text-muted-ink">
          All monitored portfolios are currently within configured thresholds.
        </div>
      ) : (
        <div className="space-y-2">
          {alerts.map((a) => {
            const tone =
              a.severity === "high"
                ? "border-rose-500/30 bg-rose-500/6"
                : a.severity === "medium"
                  ? "border-amber-500/35 bg-amber-500/8"
                  : "border-rule bg-linen/30";
            const Icon = a.severity === "info" ? Info : AlertTriangle;
            const iconColor =
              a.severity === "high"
                ? "text-rose-700 dark:text-rose-400"
                : a.severity === "medium"
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-accent";

            return (
              <div
                key={a.alertId}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs",
                  tone
                )}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <Icon className={cn("h-4 w-4 shrink-0 mt-0.5", iconColor)} />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink">{a.title}</span>
                      <span className="rounded-full border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] text-muted-ink">
                        {a.investorName}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-muted-ink leading-snug">
                      {a.summary}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleInvestigate(a)}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-medium text-accent-fg hover:opacity-90 shrink-0 transition-opacity"
                >
                  <span>Investigate</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
