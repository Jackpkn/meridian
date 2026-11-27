"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Link2, Pencil, Radio, RefreshCw, X } from "lucide-react";
import type { InvestorContext } from "@/core/domain/investor";
import type { AdvisorRole } from "@/core/domain/conversation";
import type { GuardrailMetric } from "@/core/domain/visuals";
import {
  LookThroughExposureService,
  type LookThroughReport,
} from "@/core/services/lookthrough-exposure.service";
import type { LiveHoldingValuation } from "@/core/services/mark-to-market.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";
import { cn, formatCurrency } from "@/lib/cn";
import { useWorkspace } from "@/components/layout/app-shell";
import { Markdown } from "@/components/ui/markdown";
import { GuardrailBars } from "@/components/workspace/visuals/guardrails-card";
import { BrokerSyncModal } from "./broker-sync-modal";
import { InvestorOnboardingModal } from "./investor-onboarding-modal";

const visualBrief = new VisualBriefService();
const lookThrough = new LookThroughExposureService();

type DrawerTab = "profile" | "skills" | "memory";

interface ValuationApiResponse {
  durationMs: number;
  valuation: {
    asOfTimestamp: string;
    snapshotTotalUsd: number;
    liveTotalUsd: number;
    totalDeltaVsSnapshotUsd: number;
    totalDeltaVsSnapshotPct: number;
    totalUnrealizedPnlUsd: number;
    totalUnrealizedPnlPct: number;
    liveQuotedCount: number;
    holdings: LiveHoldingValuation[];
  };
  lookThrough: LookThroughReport;
  liveGuardrailMetrics?: GuardrailMetric[];
  liveEtfConstituentsResolved: string[];
  warnings: string[];
}

interface InvestorDrawerProps {
  context: InvestorContext;
  role: AdvisorRole;
  onSaved: () => void;
  onClose: () => void;
}

export function InvestorDrawer({
  context,
  role,
  onSaved,
  onClose,
}: InvestorDrawerProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refresh } = useWorkspace();
  const [tab, setTab] = useState<DrawerTab>("profile");
  const memoryKey = `${context.profile.investorId}:${context.livingMemoryMarkdown}`;
  const [memoryOverride, setMemoryOverride] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const memoryDraft =
    memoryOverride?.key === memoryKey
      ? memoryOverride.value
      : context.livingMemoryMarkdown;
  const [saving, setSaving] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [livePricingEnabled, setLivePricingEnabled] = useState(false);

  const valuationQuery = useQuery({
    queryKey: ["investor-valuation", context.profile.investorId],
    enabled: livePricingEnabled,
    queryFn: async () => {
      const res = await fetch(
        `/api/investors/${context.profile.investorId}/valuation?t=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Live valuation unavailable");
      return res.json() as Promise<ValuationApiResponse>;
    },
  });

  const liveData = livePricingEnabled ? valuationQuery.data : undefined;
  const ltReport =
    liveData?.lookThrough ?? lookThrough.analyze(context.profile, context.cashFlow);

  const handleSaveMemory = async () => {
    if (role === "VIEWER") return;
    setSaving(true);
    try {
      const res = await fetch(`/api/investors/${context.profile.investorId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": role,
        },
        body: JSON.stringify({ livingMemoryMarkdown: memoryDraft }),
      });
      if (res.ok) {
        setMemoryOverride(null);
        onSaved();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-rule bg-paper text-ink">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-rule px-4">
        <div className="inline-flex rounded-xl border border-rule bg-linen/60 p-1 text-xs">
          {(
            [
              { id: "profile", label: "Financials" },
              { id: "skills", label: "skills.md" },
              { id: "memory", label: "Memory" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                tab === t.id ? "bg-paper text-ink shadow-2xs" : "text-muted-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {role !== "VIEWER" && (
            <>
              <button
                type="button"
                onClick={() => setShowSyncModal(true)}
                title="Sync read-only holdings from Fidelity/Schwab/IBKR CSV or Alpaca API"
                className="inline-flex items-center gap-1 rounded-lg border border-rule bg-linen/50 px-2 py-1 text-[11px] font-medium text-ink hover:border-accent/40 hover:bg-accent-soft/40 transition-colors"
              >
                <Link2 className="h-3 w-3 text-accent" />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                title="Edit holdings, cash flow, tax lots, and guardrails"
                className="inline-flex items-center gap-1 rounded-lg border border-rule bg-linen/50 px-2 py-1 text-[11px] font-medium text-ink hover:border-accent/40 hover:bg-accent-soft/40 transition-colors"
              >
                <Pencil className="h-3 w-3 text-accent" />
                <span>Edit</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close investor drawer"
            className="rounded-lg p-1.5 text-muted-ink hover:bg-linen hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === "profile" && (
          <div className="space-y-4 text-xs">
            {/* Live Mark-to-Market Valuation Bar */}
            <div className="rounded-xl border border-rule bg-linen/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                  {liveData ? "Live Mark-to-Market" : "Portfolio Value (Snapshot)"}
                </span>
                <button
                  type="button"
                  disabled={valuationQuery.isFetching}
                  onClick={() => {
                    if (!livePricingEnabled) {
                      setLivePricingEnabled(true);
                    } else {
                      void valuationQuery.refetch();
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] font-medium text-ink hover:border-accent/40 transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                    className={cn(
                      "h-2.5 w-2.5 text-accent",
                      valuationQuery.isFetching && "animate-spin"
                    )}
                  />
                  <span>
                    {valuationQuery.isFetching
                      ? "Pricing…"
                      : liveData
                        ? "Refresh Live"
                        : "Live Quotes"}
                  </span>
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <div className="text-base font-semibold text-ink">
                  {formatCurrency(
                    liveData?.valuation.liveTotalUsd ?? context.profile.portfolio.totalValue
                  )}
                </div>
                {liveData && (
                  <span
                    className={cn(
                      "font-mono text-[10.5px] font-medium",
                      liveData.valuation.totalUnrealizedPnlUsd >= 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-rose-700 dark:text-rose-300"
                    )}
                  >
                    P&amp;L {liveData.valuation.totalUnrealizedPnlUsd >= 0 ? "+" : ""}
                    {formatCurrency(liveData.valuation.totalUnrealizedPnlUsd)} (
                    {liveData.valuation.totalUnrealizedPnlPct >= 0 ? "+" : ""}
                    {liveData.valuation.totalUnrealizedPnlPct}%)
                  </span>
                )}
              </div>
              {liveData && (
                <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[9.5px] text-muted-ink">
                  <span className="inline-flex items-center gap-1 text-accent">
                    <Radio className="h-2.5 w-2.5" />
                    {liveData.valuation.liveQuotedCount} live quotes in {liveData.durationMs}ms
                  </span>
                  {liveData.liveEtfConstituentsResolved.length > 0 && (
                    <span>
                      Live ETFs: {liveData.liveEtfConstituentsResolved.join(", ")}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-rule bg-linen/35 p-3">
                <div className="text-muted-ink">Monthly Net Income</div>
                <div className="mt-1 text-sm font-semibold tabular-nums">
                  {formatCurrency(context.cashFlow.monthlyNetIncome)}
                </div>
              </div>
              <div className="rounded-xl border border-rule bg-linen/35 p-3">
                <div className="text-muted-ink">Investable Surplus</div>
                <div className="mt-1 text-sm font-semibold tabular-nums">
                  {formatCurrency(context.cashFlow.monthlyInvestableSurplus)}/mo
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-muted-ink">
                Mandate Guardrails {liveData ? "· Live" : ""}
              </h3>
              <GuardrailBars
                metrics={
                  liveData?.liveGuardrailMetrics ??
                  visualBrief.buildGuardrailMetrics(context)
                }
                compact
              />
            </div>

            <div className="rounded-xl border border-rule bg-linen/25 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                  Risk Tolerance vs. Capacity
                </span>
                <span className="rounded-full border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] font-medium text-ink">
                  Capacity: {ltReport.riskCapacity.financialRiskCapacity}
                </span>
              </div>
              <p className="text-[11px] text-muted-ink leading-relaxed">
                {ltReport.riskCapacity.capacitySummary}
              </p>
              {ltReport.hiddenConcentrationAlerts.length > 0 && (
                <div className="mt-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 space-y-1">
                  <div className="flex items-center gap-1 font-mono text-[10px] font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span>Look-Through Concentration Alert</span>
                  </div>
                  {ltReport.hiddenConcentrationAlerts.map((a, idx) => (
                    <p
                      key={idx}
                      className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug"
                    >
                      {a}
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-muted-ink">
                Holdings ({context.profile.portfolio.holdings.length})
              </h3>
              <div className="divide-y divide-rule rounded-xl border border-rule">
                {context.profile.portfolio.holdings.map((h) => {
                  const lv = liveData?.valuation.holdings.find(
                    (x) => x.symbol.toUpperCase() === h.symbol.toUpperCase()
                  );
                  const displayVal = lv ? lv.liveValueUsd : h.marketValue;
                  const displayWeight = lv ? lv.liveWeightPct : h.weightPct;
                  return (
                    <div
                      key={h.symbol}
                      className="flex items-center justify-between px-3 py-2"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 font-medium text-ink">
                          <span>{h.symbol}</span>
                          {lv?.livePrice && h.symbol !== "CASH" && (
                            <span className="font-mono text-[10px] font-normal text-muted-ink">
                              ${lv.livePrice >= 1000 ? lv.livePrice.toLocaleString("en-US", { maximumFractionDigits: 0 }) : lv.livePrice.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-ink">
                          {h.assetClass}
                          {h.shares ? ` · ${h.shares} sh` : ""}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-medium">{formatCurrency(displayVal)}</div>
                        <div className="text-[11px] text-muted-ink">
                          {displayWeight}%
                          {lv?.unrealizedPnlPct !== null && lv?.unrealizedPnlPct !== undefined && (
                            <span
                              className={cn(
                                "ml-1.5 font-mono text-[10px]",
                                lv.unrealizedPnlPct >= 0
                                  ? "text-emerald-700 dark:text-emerald-300"
                                  : "text-rose-700 dark:text-rose-300"
                              )}
                            >
                              ({lv.unrealizedPnlPct >= 0 ? "+" : ""}
                              {lv.unrealizedPnlPct}%)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === "skills" && (
          <Markdown
            content={[
              context.skillsMarkdown,
              context.preferencesMarkdown,
              context.goalsMarkdown,
            ]
              .filter(Boolean)
              .join("\n\n---\n\n")}
          />
        )}

        {tab === "memory" && (
          <div className="space-y-3">
            <textarea
              rows={14}
              disabled={role === "VIEWER"}
              value={memoryDraft}
              onChange={(e) =>
                setMemoryOverride({ key: memoryKey, value: e.target.value })
              }
              placeholder="Living investor notes, confirmed preferences, and dated research observations..."
              className="w-full rounded-xl border border-rule bg-linen/35 p-3 font-mono text-xs text-ink focus:outline-none"
            />
            {role !== "VIEWER" && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveMemory}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{saving ? "Saving..." : "Save Living Memory"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {showEditModal && (
        <InvestorOnboardingModal
          mode="edit"
          role={role}
          existingProfile={context.profile}
          onClose={() => setShowEditModal(false)}
          onSaved={() => {
            setShowEditModal(false);
            void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
            void queryClient.invalidateQueries({
              queryKey: ["investor-valuation", context.profile.investorId],
            });
            refresh();
            onSaved();
          }}
          onDeleted={() => {
            setShowEditModal(false);
            void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
            refresh();
            router.push("/investors");
          }}
        />
      )}
      {showSyncModal && (
        <BrokerSyncModal
          investorId={context.profile.investorId}
          investorName={context.profile.displayName}
          role={role}
          onClose={() => setShowSyncModal(false)}
          onSynced={() => {
            setShowSyncModal(false);
            void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
            void queryClient.invalidateQueries({
              queryKey: ["investor-valuation", context.profile.investorId],
            });
            refresh();
            onSaved();
          }}
        />
      )}
    </aside>
  );
}
