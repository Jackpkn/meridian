"use client";

import React, { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Scale,
  ShieldCheck,
} from "lucide-react";
import type { VerificationReceipt } from "@/core/domain/verification";
import { cn } from "@/lib/cn";

interface VerificationBadgeProps {
  receipt: VerificationReceipt;
}

function formatShortUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname === "/" ? "" : u.pathname.slice(0, 38);
    return `${host}${path}${u.pathname.length > 38 ? "…" : ""}`;
  } catch {
    return url.slice(0, 48);
  }
}

export function VerificationBadge({ receipt }: VerificationBadgeProps) {
  const [open, setOpen] = useState(
    receipt.status === "ungrounded" || receipt.dataQualityWarnings.length > 0
  );

  const statusMeta =
    receipt.status === "verified"
      ? {
          icon: ShieldCheck,
          tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
          label:
            receipt.totalClaimsChecked > 0
              ? `Verified · ${receipt.verifiedCount}/${receipt.totalClaimsChecked} figures grounded (${receipt.groundingRatePct}%)`
              : "Verified",
        }
      : receipt.status === "partial"
        ? {
            icon: AlertTriangle,
            tone: "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300",
            label: `Partially Verified · ${receipt.verifiedCount}/${receipt.totalClaimsChecked} grounded (${receipt.unverifiedClaims.length} flagged)`,
          }
        : {
            icon: AlertOctagon,
            tone: "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300",
            label: `Unverified Claims Flagged (${receipt.unverifiedClaims.length})`,
          };

  const StatusIcon = statusMeta.icon;
  const critic = receipt.criticReview;

  const criticTone =
    critic?.verdict === "sound"
      ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-800 dark:text-emerald-300"
      : critic?.verdict === "caution"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
        : "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300";

  return (
    <div className="rounded-xl border border-rule/80 bg-linen/25 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-linen/50 rounded-xl"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              statusMeta.tone
            )}
          >
            <StatusIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{statusMeta.label}</span>
          </span>

          {critic && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
                criticTone
              )}
            >
              <Scale className="h-3 w-3 shrink-0" />
              <span>Risk Critic: {critic.verdict}</span>
            </span>
          )}

          {receipt.dataQualityWarnings.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              {receipt.dataQualityWarnings.length} data{" "}
              {receipt.dataQualityWarnings.length === 1 ? "notice" : "notices"}
            </span>
          )}

          {receipt.primarySourceUrls.length > 0 && (
            <span className="inline-flex items-center rounded-full border border-rule bg-paper px-2 py-0.5 text-[11px] font-mono text-muted-ink">
              {receipt.primarySourceUrls.length}{" "}
              {receipt.primarySourceUrls.length === 1 ? "source" : "sources"}
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-[11px] text-muted-ink shrink-0">
          <span>Audit Receipt</span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {open && (
        <div className="border-t border-rule/70 px-3.5 py-3 space-y-3">
          {/* Devil's Advocate Counter-Case & Blind Spots */}
          {critic && (
            <div className="rounded-lg border border-rule bg-paper p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                  Devil&apos;s Advocate Risk Review
                </div>
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-mono",
                    critic.constraintCheckPassed
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                      : "border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300"
                  )}
                >
                  {critic.constraintCheckPassed
                    ? "Mandate Constraints: Compliant"
                    : "Mandate Constraints: Review Flagged"}
                </span>
              </div>
              <p className="text-ink leading-relaxed">
                <span className="font-semibold">Counter-Case: </span>
                {critic.bearCase}
              </p>
              {critic.blindSpots.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 text-muted-ink">
                  {critic.blindSpots.map((spot, idx) => (
                    <li key={idx}>{spot}</li>
                  ))}
                </ul>
              )}
              <p className="text-[11px] text-muted-ink pt-0.5">
                <span className="font-medium text-ink">Invalidation Trigger: </span>
                {critic.invalidationTrigger}
              </p>
            </div>
          )}

          {/* Flagged Unverified Claims */}
          {receipt.unverifiedClaims.length > 0 && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-red-700 dark:text-red-300">
                Unverified / Flagged Items ({receipt.unverifiedClaims.length})
              </div>
              <div className="space-y-1">
                {receipt.unverifiedClaims.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-baseline gap-2 text-[11px]"
                  >
                    <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono font-medium text-red-800 dark:text-red-200">
                      {item.rawText}
                    </span>
                    <span className="text-muted-ink">{item.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Data Freshness & Accounting Sanity Warnings */}
          {receipt.dataQualityWarnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 p-3 space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Data Freshness &amp; Sanity Notices
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900 dark:text-amber-200">
                {receipt.dataQualityWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Grounded Numeric Provenance */}
          {receipt.verifiedMatches.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                Grounded Figures ({receipt.verifiedCount})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {receipt.verifiedMatches.slice(0, 14).map((m, idx) => (
                  <span
                    key={idx}
                    title={`Matched ${m.matchedValue} from ${m.matchedTool} (${m.matchedPath})`}
                    className="inline-flex items-center gap-1 rounded-md border border-rule bg-paper px-2 py-0.5 font-mono text-[11px] text-ink"
                  >
                    <span className="font-semibold">{m.rawText}</span>
                    <span className="text-muted-ink">← {m.matchedTool}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Clickable Primary Source Trail */}
          {receipt.primarySourceUrls.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                Primary &amp; Official Sources
              </div>
              <div className="flex flex-wrap gap-1.5">
                {receipt.primarySourceUrls.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[11px] text-ink hover:bg-linen transition-colors"
                  >
                    <span className="truncate max-w-[260px]">
                      {formatShortUrl(url)}
                    </span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-muted-ink" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
