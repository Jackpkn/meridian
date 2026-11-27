"use client";

import React from "react";
import { useWorkspace } from "@/components/layout/app-shell";
import { InvestorCard } from "@/components/investors/investor-card";
import { OpportunityMonitorPanel } from "@/components/investors/opportunity-monitor-panel";

export default function InvestorsPage() {
  const { investors, runtimeProvider, isLoading } = useWorkspace();

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-6">
        <div className="border-b border-rule pb-5">
          <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-gold">
            Meridian Private Wealth Intelligence · {runtimeProvider}
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-ink">
            Managed Investor Profiles
          </h1>
          <p className="mt-1.5 text-sm text-muted-ink max-w-2xl">
            Two contrasting private-wealth mandates demonstrating strict investor
            isolation, deterministic cash-flow &amp; suitability checks, and
            primary-source noise filtering.
          </p>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-52 animate-pulse rounded-2xl border border-rule bg-linen/40"
              />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {investors.map((inv) => (
                <InvestorCard
                  key={inv.profile.investorId}
                  profile={inv.profile}
                  cashFlow={inv.cashFlow}
                  primaryThread={inv.threads[0]}
                />
              ))}
            </div>
            <OpportunityMonitorPanel />
          </>
        )}
      </div>
    </div>
  );
}
