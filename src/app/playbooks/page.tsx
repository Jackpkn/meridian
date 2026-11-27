"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import type { Playbook } from "@/core/domain/intelligence";
import { useWorkspace } from "@/components/layout/app-shell";
import { useUiStore } from "@/store/ui-store";
import { PillBadge } from "@/components/ui/badge";

export default function PlaybooksPage() {
  const router = useRouter();
  const { investors } = useWorkspace();
  const { setComposerDraft } = useUiStore();
  const [selectedInvestorId, setSelectedInvestorId] = useState("");

  const query = useQuery({
    queryKey: ["playbooks"],
    queryFn: async () => {
      const res = await fetch("/api/playbooks");
      if (!res.ok) throw new Error("Failed to load playbooks");
      return res.json() as Promise<{ playbooks: Playbook[] }>;
    },
  });

  const target =
    investors.find((i) => i.profile.investorId === selectedInvestorId) ??
    investors[0];

  const handleUsePlaybook = (pb: Playbook) => {
    if (!target || !target.threads[0]) return;
    const text = pb.template.replace(
      /\{\{INVESTOR_NAME\}\}/g,
      target.profile.displayName
    );
    setComposerDraft(target.threads[0].id, text);
    router.push(
      `/investors/${target.profile.investorId}/threads/${target.threads[0].id}`
    );
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-gold">
              Meridian Research Library
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-ink">
              Wealth Intelligence Playbooks
            </h1>
          </div>

          {investors.length > 0 && (
            <select
              aria-label="Target investor for playbook"
              value={target?.profile.investorId ?? ""}
              onChange={(e) => setSelectedInvestorId(e.target.value)}
              className="rounded-xl border border-rule bg-paper px-3 py-2 text-xs font-medium text-ink"
            >
              {investors.map((inv) => (
                <option key={inv.profile.investorId} value={inv.profile.investorId}>
                  Target: {inv.profile.displayName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(query.data?.playbooks ?? []).map((pb) => (
            <div
              key={pb.id}
              className="flex flex-col justify-between rounded-2xl border border-rule bg-paper p-5 space-y-3"
            >
              <div className="space-y-2">
                <PillBadge>{pb.category}</PillBadge>
                <h2 className="text-base font-semibold text-ink">{pb.title}</h2>
                <p className="text-xs text-muted-ink leading-relaxed">
                  {pb.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleUsePlaybook(pb)}
                className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-accent-fg hover:opacity-90"
              >
                <span>Open for {target?.profile.displayName ?? "Investor"}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
