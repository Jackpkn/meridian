"use client";

import React, { useState } from "react";
import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import type { AdvisorRole, ApprovalRequest } from "@/core/domain/conversation";

interface ApprovalCardProps {
  approval: ApprovalRequest;
  role: AdvisorRole;
  onDecide: (approvalId: string, decision: "approved" | "rejected", note?: string) => Promise<void>;
}

export function ApprovalCard({ approval, role, onDecide }: ApprovalCardProps) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const decide = async (decision: "approved" | "rejected") => {
    setSubmitting(true);
    try {
      await onDecide(approval.id, decision, note.trim() || undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="my-3 rounded-2xl border border-amber-500/35 bg-amber-500/8 p-4 space-y-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-ink">
          <ShieldAlert className="h-4 w-4 text-amber-700 dark:text-amber-300" />
          <span>{approval.actionTitle}</span>
        </div>
        <span className="rounded-full border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] uppercase">
          {approval.state}
        </span>
      </div>

      <div className="space-y-1 text-ink/90">
        <div>
          <strong className="text-ink">Target:</strong> {approval.targetSummary}
        </div>
        <div>
          <strong className="text-ink">Scope:</strong> {approval.sizingOrScope}
        </div>
        <p className="text-muted-ink">{approval.implications}</p>
      </div>

      {approval.state === "pending" && role !== "VIEWER" && (
        <div className="space-y-2 pt-1">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional advisor sign-off note..."
            className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-xs text-ink"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => decide("approved")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-fg hover:opacity-90 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve Preview
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => decide("rejected")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper px-3 py-1.5 font-medium text-ink hover:bg-linen disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Reject
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
