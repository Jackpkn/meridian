"use client";

import React, { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  ShieldAlert,
} from "lucide-react";
import type { AdvisorRole, ApprovalRequest } from "@/core/domain/conversation";
import { cn } from "@/lib/cn";

interface ApprovalDockProps {
  approvals: ApprovalRequest[];
  role: AdvisorRole;
  onDecide: (
    approvalId: string,
    decision: "approved" | "rejected",
    note?: string
  ) => Promise<void>;
}

type ChoiceId = "approve" | "reject" | "note";

export function ApprovalDock({
  approvals,
  role,
  onDecide,
}: ApprovalDockProps) {
  const [minimized, setMinimized] = useState(false);
  const [draftState, setDraftState] = useState<{
    approvalId: string;
    choice: ChoiceId;
    note: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const noteInputRef = useRef<HTMLInputElement>(null);

  if (approvals.length === 0) return null;

  const active = approvals[0];
  const readOnly = role === "VIEWER";
  const choice: ChoiceId =
    draftState?.approvalId === active.id ? draftState.choice : "approve";
  const note =
    draftState?.approvalId === active.id ? draftState.note : "";

  const setChoice = (nextChoice: ChoiceId) =>
    setDraftState({ approvalId: active.id, choice: nextChoice, note });
  const setNote = (nextNote: string) =>
    setDraftState({ approvalId: active.id, choice, note: nextNote });

  const willPaperExecute =
    Boolean(active.executionSpec) && active.executionSpec?.kind !== "advisory_only";
  const paperKindLabel = active.executionSpec?.kind.replace(/_/g, " ") ?? "";

  const handleSubmit = async (explicitDecision?: "approved" | "rejected") => {
    if (readOnly || submitting) return;
    const decision =
      explicitDecision ?? (choice === "reject" ? "rejected" : "approved");
    setSubmitting(true);
    try {
      await onDecide(active.id, decision, note.trim() || undefined);
      setDraftState(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-rule bg-paper shadow-sm overflow-hidden transition-all">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-linen/35">
        <button
          type="button"
          onClick={() => setMinimized((v) => !v)}
          className="flex items-center gap-2.5 min-w-0 text-left"
        >
          <span className="relative inline-flex shrink-0">
            <ShieldAlert className="h-4 w-4 text-gold" />
            <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-gold" />
          </span>
          <span className="text-xs font-medium text-ink truncate">
            {active.actionTitle}
          </span>
          {approvals.length > 1 && (
            <span className="rounded-full border border-rule bg-paper px-1.5 py-0.5 font-mono text-[10px] text-muted-ink shrink-0">
              1 of {approvals.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMinimized((v) => !v)}
          aria-label={minimized ? "Expand pending approval" : "Minimize pending approval"}
          className="rounded-lg p-1 text-muted-ink hover:bg-linen hover:text-ink transition-colors shrink-0"
        >
          {minimized ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {!minimized && (
        <div className="px-4 py-3 space-y-2.5 border-t border-rule/70">
          {/* Concise Context & Guardrail Implications */}
          <div className="text-xs space-y-0.5">
            <div className="text-ink/90">
              <span className="font-medium text-ink">{active.targetSummary}</span>
              <span className="text-muted-ink"> · {active.sizingOrScope}</span>
            </div>
            <p className="text-[11.5px] text-muted-ink leading-relaxed">
              {active.implications}
            </p>
          </div>

          {/* Numbered Interactive Options */}
          {readOnly ? (
            <div className="rounded-xl border border-rule bg-linen/30 px-3 py-2 text-[11.5px] text-muted-ink">
              Read-only Viewer mode — switch to Advisor or Admin in the sidebar
              to approve or reject staged actions.
            </div>
          ) : (
            <div className="space-y-1">
              {/* Option 1: Approve */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => setChoice("approve")}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                  choice === "approve"
                    ? "bg-accent-soft/80 text-ink ring-1 ring-accent/30"
                    : "text-ink/85 hover:bg-linen/60"
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-medium",
                    choice === "approve"
                      ? "bg-accent text-accent-fg"
                      : "border border-rule bg-linen/70 text-muted-ink"
                  )}
                >
                  1
                </span>
                <span className="min-w-0 truncate">
                  {willPaperExecute ? (
                    <>
                      <span className="font-medium text-accent">
                        Approve &amp; Paper-Execute ({paperKindLabel})
                      </span>{" "}
                      — {active.sizingOrScope}
                    </>
                  ) : (
                    <>
                      <span className="font-medium text-accent">(Preview)</span>{" "}
                      Approve advisory record — {active.sizingOrScope}
                    </>
                  )}
                </span>
              </button>

              {/* Option 2: Reject */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => setChoice("reject")}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                  choice === "reject"
                    ? "bg-rose-500/10 text-ink ring-1 ring-rose-500/35"
                    : "text-ink/85 hover:bg-linen/60"
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-medium",
                    choice === "reject"
                      ? "bg-rose-600 text-white"
                      : "border border-rule bg-linen/70 text-muted-ink"
                  )}
                >
                  2
                </span>
                <span>Reject &amp; keep portfolio unchanged</span>
              </button>

              {/* Option 3: Custom Advisor Note */}
              <div
                onClick={() => {
                  setChoice("note");
                  noteInputRef.current?.focus();
                }}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition-colors cursor-text",
                  choice === "note"
                    ? "bg-linen/70 text-ink ring-1 ring-accent/35"
                    : "text-muted-ink hover:bg-linen/50"
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-medium",
                    choice === "note"
                      ? "bg-accent text-accent-fg"
                      : "border border-rule bg-linen/70 text-muted-ink"
                  )}
                >
                  3
                </span>
                <input
                  ref={noteInputRef}
                  type="text"
                  disabled={submitting}
                  value={note}
                  onFocus={() => setChoice("note")}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="Add advisor sign-off note (or reason for rejection)..."
                  className="w-full bg-transparent text-xs text-ink placeholder:text-muted-ink focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Footer Action Row */}
          {!readOnly && (
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setMinimized(true)}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-ink hover:text-ink transition-colors"
              >
                Later
              </button>
              {choice === "note" && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit("rejected")}
                  className="rounded-lg border border-rule bg-paper px-3 py-1.5 text-xs font-medium text-ink hover:bg-linen disabled:opacity-50 transition-colors"
                >
                  Reject
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-opacity disabled:opacity-50",
                  choice === "reject"
                    ? "bg-rose-600 text-white hover:opacity-90"
                    : "bg-accent text-accent-fg hover:opacity-90"
                )}
              >
                <span>
                  {submitting
                    ? "Recording…"
                    : choice === "reject"
                      ? "Confirm Reject"
                      : choice === "note" && note.trim()
                        ? "Approve with Note"
                        : "Submit"}
                </span>
                <CornerDownLeft className="h-3 w-3 opacity-85" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
