"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useWorkspace } from "@/components/layout/app-shell";
import { useUiStore } from "@/store/ui-store";
import { InvestorCard } from "@/components/investors/investor-card";
import { InvestorOnboardingModal } from "@/components/investors/investor-onboarding-modal";
import { OpportunityMonitorPanel } from "@/components/investors/opportunity-monitor-panel";

export default function InvestorsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { investors, runtimeProvider, isLoading, refresh } = useWorkspace();
  const { role } = useUiStore();
  const [showCreate, setShowCreate] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-gold">
              Meridian Private Wealth Intelligence · {runtimeProvider}
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-ink">
              Managed Investor Profiles
            </h1>
            <p className="mt-1.5 text-sm text-muted-ink max-w-2xl">
              Isolated private-wealth mandates with deterministic cash-flow,
              tax-lot, ETF look-through, and primary-source verification.
            </p>
          </div>

          {role !== "VIEWER" && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg hover:opacity-90 transition-opacity shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>New Investor</span>
            </button>
          )}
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

        {showCreate && (
          <InvestorOnboardingModal
            mode="create"
            role={role}
            onClose={() => setShowCreate(false)}
            onSaved={(investorId, primaryThreadId) => {
              setShowCreate(false);
              refresh();
              void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
              if (primaryThreadId) {
                router.push(`/investors/${investorId}/threads/${primaryThreadId}`);
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
