"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AuditEntry } from "@/core/domain/conversation";
import type { RunSnapshot } from "@/core/domain/run-snapshot";
import { cn, formatRelativeTime } from "@/lib/cn";
import { PillBadge } from "@/components/ui/badge";

type Tab = "snapshots" | "audit";

function verifyTone(
  status: RunSnapshot["verificationStatus"]
): "success" | "warning" | "danger" {
  if (status === "verified") return "success";
  if (status === "partial") return "warning";
  return "danger";
}

export default function ActivityPage() {
  const [tab, setTab] = useState<Tab>("snapshots");

  const auditQuery = useQuery({
    queryKey: ["audit-log"],
    queryFn: async () => {
      const res = await fetch("/api/audit");
      if (!res.ok) throw new Error("Failed to load audit events");
      return res.json() as Promise<{ events: AuditEntry[] }>;
    },
  });

  const snapQuery = useQuery({
    queryKey: ["run-snapshots"],
    queryFn: async () => {
      const res = await fetch("/api/snapshots");
      if (!res.ok) throw new Error("Failed to load run snapshots");
      return res.json() as Promise<{ snapshots: RunSnapshot[] }>;
    },
  });

  const events = auditQuery.data?.events ?? [];
  const snapshots = snapQuery.data?.snapshots ?? [];

  const avgGroundingPct =
    snapshots.length > 0
      ? Number(
          (
            snapshots.reduce((sum, s) => sum + s.groundingRatePct, 0) /
            snapshots.length
          ).toFixed(1)
        )
      : null;
  const criticCautionCount = snapshots.filter(
    (s) => s.criticVerdict === "caution" || s.criticVerdict === "overstated"
  ).length;
  const piiSafetyAlerts =
    snapshots.reduce(
      (sum, s) =>
        sum +
        s.dataQualityWarnings.filter((w) =>
          /^(PII_REDACTED|COMPLIANCE_WARNING|CROSS_TENANT_GUARD)/i.test(w)
        ).length,
      0
    ) +
    events.reduce(
      (sum, e) =>
        sum +
        Number(e.metadata?.piiRedactedCount ?? 0) +
        Number(e.metadata?.injectionPatternsNeutralized ?? 0),
      0
    );

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-4">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-gold">
              Governance, Provenance &amp; Reproducibility
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-ink">
              Activity &amp; Frozen Run Snapshots
            </h1>
          </div>

          <div className="inline-flex rounded-xl border border-rule bg-linen/60 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab("snapshots")}
              className={cn(
                "rounded-lg px-3 py-1.5 font-medium transition-colors",
                tab === "snapshots"
                  ? "bg-accent text-accent-fg shadow-2xs"
                  : "text-muted-ink hover:text-ink"
              )}
            >
              Point-in-Time Snapshots ({snapshots.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={cn(
                "rounded-lg px-3 py-1.5 font-medium transition-colors",
                tab === "audit"
                  ? "bg-accent text-accent-fg shadow-2xs"
                  : "text-muted-ink hover:text-ink"
              )}
            >
              Audit Events ({events.length})
            </button>
          </div>
        </div>

        {/* Live Safety, Grounding & Governance Scorecard */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-rule bg-paper px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Mean Grounding
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-ink">
              {avgGroundingPct !== null ? `${avgGroundingPct}%` : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-paper px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Frozen Runs
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-ink">
              {snapshots.length}
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-paper px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Critic Flags
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-ink">
              {criticCautionCount}
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-paper px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              PII / Guardrail Intercepts
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-ink">
              {piiSafetyAlerts}
            </div>
          </div>
        </div>

        {tab === "snapshots" ? (
          snapshots.length === 0 ? (
            <div className="rounded-2xl border border-rule bg-linen/30 p-6 text-xs text-muted-ink space-y-1">
              <div className="font-medium text-ink">
                No frozen point-in-time run snapshots yet
              </div>
              <p>
                Every completed research run automatically persists an immutable
                snapshot recording the exact prompt SHA-256 hash, market data
                as-of date, model provider, tools executed, grounding rate, and
                risk critic verdict so past outputs can be audited without
                look-ahead bias.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {snapshots.map((s) => (
                <div
                  key={s.snapshotId}
                  className="rounded-2xl border border-rule bg-paper p-4 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">
                        {s.investorName}
                      </span>
                      <PillBadge tone={verifyTone(s.verificationStatus)}>
                        {s.verificationStatus} · {s.groundingRatePct}%
                      </PillBadge>
                      {s.criticVerdict && (
                        <PillBadge
                          tone={
                            s.criticVerdict === "sound"
                              ? "success"
                              : s.criticVerdict === "caution"
                                ? "warning"
                                : "danger"
                          }
                        >
                          Critic: {s.criticVerdict}
                        </PillBadge>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-muted-ink">
                      {formatRelativeTime(s.researchTimestamp)}
                    </span>
                  </div>

                  <div className="font-medium text-ink">Q: {s.question}</div>
                  {s.answerExcerpt && (
                    <p className="text-muted-ink line-clamp-2">
                      {s.answerExcerpt}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-rule/80 bg-linen/30 px-3 py-2 font-mono text-[10.5px] sm:grid-cols-4">
                    <div>
                      <span className="text-muted-ink block">Prompt Hash</span>
                      <span className="text-ink">{s.promptHash}</span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Market Data As-Of</span>
                      <span className="text-ink">
                        {s.marketDataAsOf ?? "None fetched"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Profile As-Of</span>
                      <span className="text-ink">{s.investorProfileAsOf}</span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Model Provider</span>
                      <span className="text-ink truncate block" title={s.modelProvider}>
                        {s.modelProvider}
                      </span>
                    </div>
                  </div>

                  {s.toolsExecuted.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {s.toolsExecuted.map((tool) => (
                        <span
                          key={tool}
                          className="rounded border border-rule bg-linen/40 px-1.5 py-0.5 font-mono text-[10px] text-ink"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : events.length === 0 ? (
          <div className="rounded-2xl border border-rule bg-linen/30 p-6 text-xs text-muted-ink">
            No research runs or approval decisions recorded yet. Run an analysis
            on Elena Vance or David Chen to populate the audit trail.
          </div>
        ) : (
          <div className="divide-y divide-rule rounded-2xl border border-rule bg-paper">
            {events.map((e) => (
              <div
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <PillBadge>{e.category}</PillBadge>
                  <span className="font-mono font-medium text-ink">
                    {e.action}
                  </span>
                  {e.investorName && (
                    <span className="text-muted-ink">· {e.investorName}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-ink">
                  {e.actorRole} · {formatRelativeTime(e.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
