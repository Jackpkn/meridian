"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import type { InvestorContext } from "@/core/domain/investor";
import type { ResearchThread } from "@/core/domain/conversation";
import { formatCurrency } from "@/lib/cn";
import { Markdown } from "@/components/ui/markdown";
import { PillBadge } from "@/components/ui/badge";

export default function InvestorDetailPage() {
  const { investorId } = useParams<{ investorId: string }>();

  const query = useQuery({
    queryKey: ["investor-detail", investorId],
    queryFn: async () => {
      const res = await fetch(`/api/investors/${investorId}`);
      if (!res.ok) throw new Error("Investor not found");
      return res.json() as Promise<{
        context: InvestorContext;
        threads: ResearchThread[];
      }>;
    },
  });

  if (query.isLoading || !query.data) {
    return (
      <div className="flex-1 p-6 text-xs text-muted-ink">
        Loading investor profile...
      </div>
    );
  }

  const { context, threads } = query.data;
  const { profile, cashFlow } = context;
  const deskHref = threads[0]
    ? `/investors/${profile.investorId}/threads/${threads[0].id}`
    : "/investors";

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-5">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-serif text-3xl font-medium text-ink">
                {profile.displayName}
              </h1>
              <PillBadge>{profile.riskProfile}</PillBadge>
            </div>
            <p className="mt-1 text-sm text-muted-ink">
              {profile.mandate} · {profile.horizon} · {profile.jurisdiction}
            </p>
          </div>
          <Link
            href={deskHref}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-medium text-paper hover:opacity-90"
          >
            <span>Open Intelligence Desk</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-xl border border-rule bg-linen/35 p-4">
            <div className="text-muted-ink">Total Portfolio</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {formatCurrency(profile.portfolio.totalValue)}
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-linen/35 p-4">
            <div className="text-muted-ink">Liquid Cash</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {formatCurrency(profile.portfolio.liquidCash)}
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-linen/35 p-4">
            <div className="text-muted-ink">Monthly Surplus</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {formatCurrency(cashFlow.monthlyInvestableSurplus)}/mo
            </div>
          </div>
          <div className="rounded-xl border border-rule bg-linen/35 p-4">
            <div className="text-muted-ink">Emergency Runway</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {cashFlow.emergencyRunwayMonths} months
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-rule bg-paper p-5">
          <Markdown content={context.skillsMarkdown} />
        </div>
      </div>
    </div>
  );
}
