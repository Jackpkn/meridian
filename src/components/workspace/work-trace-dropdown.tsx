"use client";

import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import type { ToolExecution } from "@/core/domain/conversation";
import { ThinkingBlock } from "./thinking-block";
import { getToolLabel, ToolStepCard } from "./tool-step-card";

export type TraceStepItem =
  | {
      kind: "thought";
      id: string;
      summary: string;
      detail?: string;
      isLive?: boolean;
    }
  | {
      kind: "tool";
      id: string;
      execution: ToolExecution;
    };

interface WorkTraceDropdownProps {
  items: TraceStepItem[];
  isLive?: boolean;
}

function formatDuration(totalMs: number): string {
  if (totalMs <= 0) return "";
  if (totalMs < 1000) return `${totalMs}ms`;
  return `${(totalMs / 1000).toFixed(1)}s`;
}

function getActiveStatusLabel(items: TraceStepItem[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "tool" && item.execution.status === "running") {
      return getToolLabel(item.execution.toolName, true);
    }
    if (item.kind === "thought") {
      return item.summary.replace(/\*\*/g, "").trim();
    }
  }
  return "Analyzing…";
}

export function WorkTraceDropdown({
  items,
  isLive = false,
}: WorkTraceDropdownProps) {
  // Expanded while live so progress is visible; auto-collapsed once finished
  const [open, setOpen] = useState(isLive);

  if (items.length === 0) return null;

  // Avoid showing a redundant inner "Connecting to model..." row beneath the identical header
  const isConnectingOnly =
    items.length === 1 && items[0].id === "__connecting__";

  const toolItems = items.filter(
    (i): i is Extract<TraceStepItem, { kind: "tool" }> => i.kind === "tool"
  );
  const thoughtCount = items.length - toolItems.length;
  const totalToolMs = toolItems.reduce(
    (sum, t) => sum + (t.execution.durationMs ?? 0),
    0
  );
  const durationLabel = formatDuration(totalToolMs);

  const countParts: string[] = [];
  if (toolItems.length > 0) {
    countParts.push(
      `${toolItems.length} ${toolItems.length === 1 ? "check" : "checks"}`
    );
  }
  if (thoughtCount > 0) {
    countParts.push(
      `${thoughtCount} ${thoughtCount === 1 ? "thought" : "thoughts"}`
    );
  }

  const headerTitle = isLive
    ? `Working · ${getActiveStatusLabel(items)}`
    : `Worked${durationLabel ? ` (${durationLabel})` : ""}${countParts.length > 0 ? ` · ${countParts.join(", ")}` : ""}`;

  return (
    <div className="rounded-xl border border-rule/80 bg-linen/25">
      <button
        type="button"
        disabled={isConnectingOnly}
        onClick={() => !isConnectingOnly && setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs text-muted-ink hover:text-ink transition-colors disabled:cursor-default disabled:hover:text-muted-ink"
      >
        <span className="flex items-center gap-2 min-w-0">
          {isLive ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-ink" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <span className="font-medium truncate text-left">{headerTitle}</span>
        </span>
        {!isConnectingOnly &&
          (open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          ))}
      </button>

      {open && !isConnectingOnly && (
        <div className="border-t border-rule/70 px-3 py-2.5 space-y-2">
          {items.map((item) =>
            item.kind === "thought" ? (
              <ThinkingBlock
                key={item.id}
                summary={item.summary}
                detail={item.detail}
                isLive={Boolean(item.isLive)}
                defaultOpen={Boolean(item.isLive)}
              />
            ) : (
              <ToolStepCard key={item.id} execution={item.execution} />
            )
          )}
        </div>
      )}
    </div>
  );
}
