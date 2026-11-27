"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import type { AuditEntry } from "@/core/domain/conversation";
import { formatRelativeTime } from "@/lib/cn";
import { PillBadge } from "@/components/ui/badge";

export default function ActivityPage() {
  const query = useQuery({
    queryKey: ["audit-log"],
    queryFn: async () => {
      const res = await fetch("/api/audit");
      return res.json() as Promise<{ events: AuditEntry[] }>;
    },
  });

  const events = query.data?.events ?? [];

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-7 space-y-5">
        <div className="border-b border-rule pb-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-muted-ink">
            Governance &amp; Provenance
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium text-ink">
            Activity &amp; Audit Trail
          </h1>
        </div>

        {events.length === 0 ? (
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
                  <span className="font-mono font-medium text-ink">{e.action}</span>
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
