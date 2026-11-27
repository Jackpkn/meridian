"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { AdvisorRole, ApprovalRequest } from "@/core/domain/conversation";
import { cn } from "@/lib/cn";

interface ApprovalCardProps {
  approval: ApprovalRequest;
  role: AdvisorRole;
  onDecide: (
    approvalId: string,
    decision: "approved" | "rejected",
    note?: string
  ) => Promise<void>;
  onRollback?: (approvalId: string) => Promise<void>;
}

/**
 * Compact inline audit marker inside the chat transcript:
 * - While pending, points cleanly to the docked ApprovalDock pinned above the composer.
 * - Once approved/rejected, displays a scannable 1-line decision receipt with expandable detail
 *   and 1-click rollback for paper-ledger mutations.
 */
export function ApprovalCard({ approval, role, onRollback }: ApprovalCardProps) {
  const [open, setOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  const canRollback =
    approval.state === "approved" &&
    Boolean(approval.beforeProfileSnapshot) &&
    !approval.rolledBackAt &&
    role !== "VIEWER" &&
    Boolean(onRollback);

  const handleRollback = async () => {
    if (!onRollback) return;
    setRollingBack(true);
    try {
      await onRollback(approval.id);
    } finally {
      setRollingBack(false);
    }
  };

  const meta =
    approval.state === "approved"
      ? {
          icon: CheckCircle2,
          tone: "text-emerald-700 dark:text-emerald-300",
          label: "Approved",
        }
      : approval.state === "rejected"
        ? {
            icon: XCircle,
            tone: "text-rose-700 dark:text-rose-300",
            label: "Rejected",
          }
        : {
            icon: Clock,
            tone: "text-gold",
            label: "Pending review below",
          };

  const Icon = meta.icon;

  return (
    <div className="py-0.5 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group inline-flex max-w-full flex-wrap items-center gap-1.5 text-left text-muted-ink hover:text-ink transition-colors"
      >
        <Icon className={cn("h-3.5 w-3.5 shrink-0", meta.tone)} />
        <span className={cn("font-medium", meta.tone)}>{meta.label}</span>
        <span className="text-muted-ink">·</span>
        <span className="font-medium text-ink truncate">
          {approval.actionTitle}
        </span>
        {approval.decisionNote && (
          <span className="text-muted-ink italic truncate max-w-[260px]">
            — &ldquo;{approval.decisionNote}&rdquo;
          </span>
        )}
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
      </button>

      {open && (
        <div className="mt-1.5 ml-1.5 border-l border-rule/80 pl-3.5 space-y-1 text-[11.5px] text-muted-ink">
          <div>
            <span className="font-medium text-ink">Target: </span>
            {approval.targetSummary}
          </div>
          <div>
            <span className="font-medium text-ink">Scope: </span>
            {approval.sizingOrScope}
          </div>
          {approval.executionSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/8 px-2 py-1 text-emerald-800 dark:text-emerald-300">
              <span>
                <span className="font-medium">Paper Ledger: </span>
                {approval.executionSummary}
              </span>
              {canRollback && (
                <button
                  type="button"
                  disabled={rollingBack}
                  onClick={() => void handleRollback()}
                  className="inline-flex items-center gap-1 rounded border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] font-medium text-ink hover:border-amber-500/50 disabled:opacity-50"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>{rollingBack ? "Undoing…" : "Undo Paper Trade"}</span>
                </button>
              )}
              {approval.rolledBackAt && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800 dark:text-amber-300">
                  Rolled back
                </span>
              )}
            </div>
          )}
          <p className="leading-relaxed">{approval.implications}</p>
          {approval.decidedByRole && (
            <div className="font-mono text-[10.5px]">
              Decided by {approval.decidedByRole}
              {approval.decidedAt
                ? ` · ${new Date(approval.decidedAt).toLocaleString()}`
                : ""}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
