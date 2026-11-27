"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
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
  const secs = totalMs / 1000;
  if (secs < 10) return `${secs.toFixed(1)}s`;
  if (secs < 60) return `${Math.round(secs)}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = Math.round(secs % 60);
  return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`;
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
  // Client-safe default: show structured tool checks, inputs, outputs & latencies;
  // keep raw private model chain-of-thought hidden unless explicitly toggled for debugging.
  const [showRawReasoning, setShowRawReasoning] = useState(false);

  if (items.length === 0) return null;

  // Avoid showing a redundant inner "Connecting to model..." row beneath the identical header
  const isConnectingOnly =
    items.length === 1 && items[0].id === "__connecting__";

  const toolItems = items.filter(
    (i): i is Extract<TraceStepItem, { kind: "tool" }> => i.kind === "tool"
  );
  const thoughtItems = items.filter(
    (i): i is Extract<TraceStepItem, { kind: "thought" }> => i.kind === "thought"
  );
  const totalToolMs = toolItems.reduce(
    (sum, t) => sum + (t.execution.durationMs ?? 0),
    0
  );
  const durationLabel = formatDuration(totalToolMs);

  const countParts: string[] = [];
  if (toolItems.length > 0) {
    countParts.push(
      `${toolItems.length} ${toolItems.length === 1 ? "verified check" : "verified checks"}`
    );
  }

  const visibleItems = showRawReasoning ? items : toolItems;

  const primaryLabel = isLive
    ? isConnectingOnly
      ? items[0].kind === "thought" &&
        items[0].summary !== "Connecting to model…"
        ? items[0].summary
        : "Loading..."
      : `Working · ${getActiveStatusLabel(items)}`
    : durationLabel
      ? `Worked for ${durationLabel}`
      : "Worked";

  return (
    <div className="py-0.5">
      <button
        type="button"
        disabled={isConnectingOnly}
        onClick={() => !isConnectingOnly && setOpen((v) => !v)}
        aria-expanded={!isConnectingOnly ? open : undefined}
        className="group inline-flex max-w-full items-center gap-1.5 text-[13px] text-muted-ink hover:text-ink transition-colors disabled:cursor-default disabled:hover:text-muted-ink"
      >
        {isLive && (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-accent" />
        )}
        <span className="truncate font-normal">{primaryLabel}</span>
        {!isConnectingOnly &&
          (open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100" />
          ))}
        {!isLive && countParts.length > 0 && (
          <span className="ml-1 text-xs text-muted-ink/75 truncate">
            · {countParts.join(" · ")}
          </span>
        )}
      </button>

      {open && !isConnectingOnly && (
        <div className="mt-2 ml-1.5 border-l border-rule/80 pl-3.5 space-y-2">
          {visibleItems.length === 0 && isLive && (
            <div className="text-xs text-muted-ink">
              Executing analytical checks…
            </div>
          )}
          {visibleItems.map((item) =>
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
          {thoughtItems.length > 0 && !isLive && (
            <button
              type="button"
              onClick={() => setShowRawReasoning((v) => !v)}
              className="font-mono text-[10px] text-muted-ink/80 hover:text-ink underline-offset-2 hover:underline"
            >
              {showRawReasoning
                ? "Hide raw model reasoning"
                : `Show raw model reasoning (${thoughtItems.length} dev notes)`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
