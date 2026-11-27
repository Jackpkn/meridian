"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import type { InvestorContext } from "@/core/domain/investor";
import type { AdvisorRole } from "@/core/domain/conversation";
import { LookThroughExposureService } from "@/core/services/lookthrough-exposure.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";
import { formatCurrency } from "@/lib/cn";
import { Markdown } from "@/components/ui/markdown";
import { GuardrailBars } from "@/components/workspace/visuals/guardrails-card";

const visualBrief = new VisualBriefService();
const lookThrough = new LookThroughExposureService();

type DrawerTab = "profile" | "skills" | "memory";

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
  const [tab, setTab] = useState<DrawerTab>("profile");
  const [memoryDraft, setMemoryDraft] = useState(context.livingMemoryMarkdown);
  const [saving, setSaving] = useState(false);
  const ltReport = lookThrough.analyze(context.profile, context.cashFlow);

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
      if (res.ok) onSaved();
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
        <button
          type="button"
          onClick={onClose}
          aria-label="Close investor drawer"
          className="rounded-lg p-1.5 text-muted-ink hover:bg-linen hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === "profile" && (
          <div className="space-y-4 text-xs">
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
                Mandate Guardrails
              </h3>
              <GuardrailBars
                metrics={visualBrief.buildGuardrailMetrics(context)}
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
                {context.profile.portfolio.holdings.map((h) => (
                  <div
                    key={h.symbol}
                    className="flex items-center justify-between px-3 py-2"
                  >
                    <div>
                      <div className="font-medium text-ink">{h.symbol}</div>
                      <div className="text-[11px] text-muted-ink">{h.assetClass}</div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-medium">{formatCurrency(h.marketValue)}</div>
                      <div className="text-[11px] text-muted-ink">{h.weightPct}%</div>
                    </div>
                  </div>
                ))}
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
              onChange={(e) => setMemoryDraft(e.target.value)}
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
    </aside>
  );
}
