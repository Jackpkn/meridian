"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight, ShieldAlert, TrendingUp, Wallet } from "lucide-react";
import type { CashFlowCapacity, InvestorProfile } from "@/core/domain/investor";
import type { ResearchThread } from "@/core/domain/conversation";
import { formatCurrency } from "@/lib/cn";
import { PillBadge } from "@/components/ui/badge";

interface InvestorCardProps {
  profile: InvestorProfile;
  cashFlow: CashFlowCapacity;
  primaryThread?: ResearchThread;
}

export function InvestorCard({
  profile,
  cashFlow,
  primaryThread,
}: InvestorCardProps) {
  const href = primaryThread
    ? `/investors/${profile.investorId}/threads/${primaryThread.id}`
    : `/investors/${profile.investorId}`;

  return (
    <Link
      href={href}
      className="group block rounded-2xl border border-rule bg-paper p-5 shadow-2xs transition-colors hover:border-accent/45 hover:bg-linen/25 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-semibold text-ink">
              {profile.displayName}
            </h2>
            <PillBadge>{profile.riskProfile}</PillBadge>
          </div>
          <p className="mt-0.5 text-xs text-muted-ink truncate">
            {profile.mandate} · {profile.horizon}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-ink group-hover:text-accent transition-colors" />
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-xl border border-rule/80 bg-linen/35 p-3 text-xs">
        <div>
          <div className="flex items-center gap-1 text-[11px] text-muted-ink">
            <Wallet className="h-3 w-3" />
            Portfolio
          </div>
          <div className="mt-0.5 font-semibold tabular-nums text-ink">
            {formatCurrency(profile.portfolio.totalValue)}
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1 text-[11px] text-muted-ink">
            <TrendingUp className="h-3 w-3" />
            Surplus / mo
          </div>
          <div className="mt-0.5 font-semibold tabular-nums text-ink">
            {formatCurrency(cashFlow.monthlyInvestableSurplus)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-muted-ink">Runway</div>
          <div className="mt-0.5 font-semibold tabular-nums text-ink">
            {cashFlow.emergencyRunwayMonths} mo
          </div>
        </div>
      </div>

      <div className="space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {profile.portfolio.holdings.slice(0, 4).map((h) => (
            <span
              key={h.symbol}
              className="rounded-md border border-rule bg-linen/50 px-1.5 py-0.5 font-mono text-[11px]"
            >
              {h.symbol} {h.weightPct}%
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-[11.5px] text-muted-ink">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            Exclusions: {profile.constraints.exclusions.join(", ") || "None"}
          </span>
        </div>
      </div>
    </Link>
  );
}
