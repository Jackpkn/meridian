"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, ShieldCheck, TrendingDown, TrendingUp } from "lucide-react";
import type { ResearchDecision } from "@/core/domain/knowledge-loop";
import { PillBadge } from "@/components/ui/badge";
import { cn, formatRelativeTime } from "@/lib/cn";
import { useUiStore } from "@/store/ui-store";

interface InvestorScorecard {
  investorId: string;
  slug: string;
  displayName: string;
  riskProfile: string;
  totalDecisions: number;
  evaluatedCount: number;
  directionalHitRatePct: number;
  meanBrierScore: number | null;
  calibrationAssessment: string;
  whatWorked: string[];
  whatFailed: string[];
  decisions: ResearchDecision[];
}

interface TrackRecordPayload {
  aggregate: {
    totalDecisions: number;
    evaluatedCount: number;
    directionalHitRatePct: number;
    meanBrierScore: number | null;
  };
  scorecards: InvestorScorecard[];
}

function outcomeTone(
  status: ResearchDecision["outcomeStatus"]
): "neutral" | "success" | "warning" | "danger" {
  if (status === "correct") return "success";
  if (status === "incorrect") return "danger";
  if (status === "invalidated") return "warning";
  return "neutral";
}

function quadrantMeta(q: ResearchDecision["quadrant"]): {
  label: string;
  tone: "success" | "warning" | "danger" | "neutral";
} | null {
  if (q === "good_process_good_outcome") {
    return { label: "Good Process · Good Outcome", tone: "success" };
  }
  if (q === "good_process_bad_luck") {
    return { label: "Good Process · Bad Luck", tone: "neutral" };
  }
  if (q === "bad_process_lucky_outcome") {
    return { label: "Lucky Outcome · Weak Process", tone: "warning" };
  }
  if (q === "bad_process_bad_outcome") {
    return { label: "Weak Process · Bad Outcome", tone: "danger" };
  }
  return null;
}

export default function TrackRecordPage() {
  const queryClient = useQueryClient();
  const { role } = useUiStore();
  const [selectedInvestorId, setSelectedInvestorId] = useState<string>("all");
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});

  const query = useQuery({
    queryKey: ["track-record"],
    queryFn: async () => {
      const res = await fetch("/api/track-record");
      return res.json() as Promise<TrackRecordPayload>;
    },
  });

  const evaluateMutation = useMutation({
    mutationFn: async (investorId?: string) => {
      const res = await fetch("/api/track-record", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": role,
        },
        body: JSON.stringify({
          action: "evaluate",
          ...(investorId && investorId !== "all" ? { investorId } : {}),
        }),
      });
      if (!res.ok) throw new Error("Failed to evaluate live outcomes.");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["track-record"] });
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: async (input: {
      investorId: string;
      decisionId: string;
      feedback: string;
    }) => {
      const res = await fetch("/api/track-record", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": role,
        },
        body: JSON.stringify({ action: "feedback", ...input }),
      });
      if (!res.ok) throw new Error("Failed to save feedback.");
      return res.json();
    },
    onSuccess: (_data, variables) => {
      setFeedbackDrafts((prev) => ({ ...prev, [variables.decisionId]: "" }));
      queryClient.invalidateQueries({ queryKey: ["track-record"] });
    },
  });

  const scorecards = query.data?.scorecards ?? [];
  const activeScorecard =
    selectedInvestorId === "all"
      ? null
      : scorecards.find((s) => s.investorId === selectedInvestorId) ?? null;

  const totalDecisions = activeScorecard
    ? activeScorecard.totalDecisions
    : query.data?.aggregate.totalDecisions ?? 0;
  const evaluatedCount = activeScorecard
    ? activeScorecard.evaluatedCount
    : query.data?.aggregate.evaluatedCount ?? 0;
  const hitRatePct = activeScorecard
    ? activeScorecard.directionalHitRatePct
    : query.data?.aggregate.directionalHitRatePct ?? 0;
  const meanBrier = activeScorecard
    ? activeScorecard.meanBrierScore
    : query.data?.aggregate.meanBrierScore ?? null;

  const whatWorked = activeScorecard
    ? activeScorecard.whatWorked
    : scorecards.flatMap((s) => s.whatWorked).slice(0, 8);
  const whatFailed = activeScorecard
    ? activeScorecard.whatFailed
    : scorecards.flatMap((s) => s.whatFailed).slice(0, 8);

  const visibleDecisions = activeScorecard
    ? activeScorecard.decisions.map((d) => ({
        ...d,
        investorDisplayName: activeScorecard.displayName,
      }))
    : scorecards
        .flatMap((s) =>
          s.decisions.map((d) => ({ ...d, investorDisplayName: s.displayName }))
        )
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const calibrationVerdict = activeScorecard
    ? activeScorecard.calibrationAssessment
    : meanBrier === null
      ? "No evaluated outcomes yet — log theses in research threads to build an auditable track record."
      : meanBrier <= 0.18
        ? "Well-calibrated across evaluated theses (target Brier ≤ 0.18)."
        : meanBrier <= 0.25
          ? "Moderate calibration — inspect missed drivers below."
          : "Overconfident calibration — stage weight/skills updates via approval gate.";

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-4">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-gold">
              Closed Knowledge Loop · Calibration &amp; Outcomes
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-ink">
              Track Record &amp; Calibration Scorecard
            </h1>
          </div>

          <button
            type="button"
            disabled={role === "VIEWER" || evaluateMutation.isPending}
            onClick={() => evaluateMutation.mutate(selectedInvestorId)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg transition-opacity",
              role === "VIEWER" || evaluateMutation.isPending
                ? "opacity-50 cursor-not-allowed"
                : "hover:opacity-90"
            )}
          >
            <RefreshCw
              className={cn(
                "h-3.5 w-3.5",
                evaluateMutation.isPending && "animate-spin"
              )}
            />
            <span>
              {evaluateMutation.isPending
                ? "Checking Live Market Prices…"
                : "Re-Evaluate Live Outcomes"}
            </span>
          </button>
        </div>

        {/* Investor Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedInvestorId("all")}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              selectedInvestorId === "all"
                ? "border-accent bg-accent text-accent-fg"
                : "border-rule bg-paper text-ink/80 hover:bg-linen"
            )}
          >
            All Investors ({query.data?.aggregate.totalDecisions ?? 0})
          </button>
          {scorecards.map((s) => (
            <button
              key={s.investorId}
              type="button"
              onClick={() => setSelectedInvestorId(s.investorId)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                selectedInvestorId === s.investorId
                  ? "border-accent bg-accent text-accent-fg"
                  : "border-rule bg-paper text-ink/80 hover:bg-linen"
              )}
            >
              {s.displayName} ({s.totalDecisions})
            </button>
          ))}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-rule bg-paper p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Logged Theses
            </div>
            <div className="mt-1 font-serif text-2xl font-medium text-ink">
              {totalDecisions}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-ink">
              {evaluatedCount} evaluated · {totalDecisions - evaluatedCount} open
            </div>
          </div>

          <div className="rounded-2xl border border-rule bg-paper p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Directional Hit Rate
            </div>
            <div className="mt-1 font-serif text-2xl font-medium text-ink">
              {evaluatedCount > 0 ? `${hitRatePct}%` : "—"}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-ink">
              Verified against live realized prices
            </div>
          </div>

          <div className="rounded-2xl border border-rule bg-paper p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Mean Brier Score
            </div>
            <div className="mt-1 font-serif text-2xl font-medium text-ink">
              {meanBrier !== null ? meanBrier.toFixed(4) : "—"}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-ink">
              Lower is better (target ≤ 0.18)
            </div>
          </div>

          <div className="rounded-2xl border border-rule bg-paper p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
              Calibration Status
            </div>
            <div className="mt-1.5 flex items-start gap-1.5 text-xs text-ink leading-snug">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
              <span>{calibrationVerdict}</span>
            </div>
          </div>
        </div>

        {/* Driver Post-Mortem */}
        {(whatWorked.length > 0 || whatFailed.length > 0) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4 space-y-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <TrendingUp className="h-3.5 w-3.5" />
                <span>Drivers That Worked</span>
              </div>
              {whatWorked.length === 0 ? (
                <p className="text-xs text-muted-ink">None evaluated yet.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-xs text-ink">
                  {whatWorked.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-red-500/25 bg-red-500/5 p-4 space-y-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-red-700 dark:text-red-300">
                <TrendingDown className="h-3.5 w-3.5" />
                <span>Drivers That Missed</span>
              </div>
              {whatFailed.length === 0 ? (
                <p className="text-xs text-muted-ink">No missed drivers recorded.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-xs text-ink">
                  {whatFailed.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Decision Ledger */}
        {visibleDecisions.length === 0 ? (
          <div className="rounded-2xl border border-rule bg-linen/30 p-6 text-xs text-muted-ink space-y-1.5">
            <div className="font-medium text-ink">No logged research theses yet</div>
            <p>
              When Meridian logs a recommendation with an entry price, confidence
              score, and invalidation trigger via the Knowledge Loop, every thesis
              appears here so investors can verify hit rate and Brier calibration
              against actual realized market prices.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleDecisions.map((d) => {
              const draft = feedbackDrafts[d.decisionId] ?? "";
              return (
                <div
                  key={d.decisionId}
                  className="rounded-2xl border border-rule bg-paper p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">
                        {d.symbol}
                      </span>
                      <PillBadge>{d.action}</PillBadge>
                      <PillBadge tone={outcomeTone(d.outcomeStatus)}>
                        {d.outcomeStatus}
                      </PillBadge>
                      {quadrantMeta(d.quadrant) && (
                        <PillBadge tone={quadrantMeta(d.quadrant)!.tone}>
                          {quadrantMeta(d.quadrant)!.label}
                        </PillBadge>
                      )}
                      {d.invalidationStatus && (
                        <PillBadge
                          tone={
                            d.invalidationStatus === "tripped"
                              ? "danger"
                              : d.invalidationStatus === "review_due"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          Thesis: {d.invalidationStatus.replace("_", " ")}
                        </PillBadge>
                      )}
                      <span className="text-xs text-muted-ink">
                        {d.investorDisplayName} · Expected{" "}
                        <span className="font-medium text-ink">
                          {d.expectedDirection}
                        </span>{" "}
                        ({Math.round(d.confidence * 100)}% conf, {d.horizonDays}d
                        {d.reviewDueAt ? ` · review ${d.reviewDueAt}` : ""})
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-ink">
                      {formatRelativeTime(d.createdAt)}
                    </span>
                  </div>

                  <p className="text-xs text-ink leading-relaxed">{d.thesis}</p>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-rule/80 bg-linen/30 px-3 py-2 text-[11px] sm:grid-cols-5 font-mono">
                    <div>
                      <span className="text-muted-ink block">Entry Price</span>
                      <span className="text-ink font-medium">
                        ${d.entryPrice.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Realized Price</span>
                      <span className="text-ink font-medium">
                        {d.realizedPrice !== null
                          ? `$${d.realizedPrice.toLocaleString()}`
                          : "Pending"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Realized Return</span>
                      <span
                        className={cn(
                          "font-medium",
                          d.realizedReturnPct === null
                            ? "text-muted-ink"
                            : d.realizedReturnPct >= 0
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-red-700 dark:text-red-300"
                        )}
                      >
                        {d.realizedReturnPct !== null
                          ? `${d.realizedReturnPct >= 0 ? "+" : ""}${d.realizedReturnPct}%`
                          : "—"}
                        {d.excessReturnPct !== null && d.excessReturnPct !== undefined && (
                          <span className="ml-1 text-[10px] text-muted-ink">
                            (α {d.excessReturnPct >= 0 ? "+" : ""}
                            {d.excessReturnPct}%)
                          </span>
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Process Quality</span>
                      <span className="text-ink font-medium">
                        {d.processQualityScore !== undefined
                          ? `${d.processQualityScore}/100`
                          : "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-ink block">Brier Score</span>
                      <span className="text-ink font-medium">
                        {d.brierScore !== null ? d.brierScore.toFixed(4) : "—"}
                      </span>
                    </div>
                  </div>

                  <div className="text-[11px] text-muted-ink space-y-1">
                    <div>
                      <span className="font-medium text-ink">Invalidation: </span>
                      {d.invalidationCondition}
                    </div>
                    {d.keyDrivers.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {d.keyDrivers.map((dr, idx) => (
                          <span
                            key={idx}
                            className="rounded-md border border-rule bg-linen/40 px-2 py-0.5 font-mono text-[10px] text-ink"
                          >
                            {dr}
                          </span>
                        ))}
                      </div>
                    )}
                    {d.userFeedback && (
                      <div className="rounded-lg border border-rule bg-linen/30 px-2.5 py-1.5 text-ink">
                        <span className="font-medium">Advisor Feedback: </span>
                        {d.userFeedback}
                      </div>
                    )}
                  </div>

                  {role !== "VIEWER" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!draft.trim()) return;
                        feedbackMutation.mutate({
                          investorId: d.investorId,
                          decisionId: d.decisionId,
                          feedback: draft.trim(),
                        });
                      }}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) =>
                          setFeedbackDrafts((prev) => ({
                            ...prev,
                            [d.decisionId]: e.target.value,
                          }))
                        }
                        placeholder="Add post-mortem feedback or calibration note…"
                        className="flex-1 rounded-lg border border-rule bg-linen/20 px-2.5 py-1.5 text-xs text-ink placeholder:text-muted-ink focus:outline-none focus:border-ink"
                      />
                      <button
                        type="submit"
                        disabled={!draft.trim() || feedbackMutation.isPending}
                        className="rounded-lg border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:bg-linen disabled:opacity-40"
                      >
                        Save Note
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
