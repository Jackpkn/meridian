"use client";

import React from "react";
import type {
  AdvisorRole,
  ApprovalRequest,
  ChatMessage,
  ToolExecution,
} from "@/core/domain/conversation";
import { Markdown } from "@/components/ui/markdown";
import { ApprovalCard } from "./approval-card";
import { ThinkingBlock } from "./thinking-block";
import { VerificationBadge } from "./verification-badge";
import { VisualBriefPanel } from "./visuals/visual-brief-panel";
import {
  WorkTraceDropdown,
  type TraceStepItem,
} from "./work-trace-dropdown";

export type LiveTimelineItem = TraceStepItem;

interface ChatTimelineProps {
  messages: ChatMessage[];
  toolExecutions: ToolExecution[];
  approvals: ApprovalRequest[];
  role: AdvisorRole;
  streamingText: string;
  streamingItems: LiveTimelineItem[];
  onDecideApproval: (
    approvalId: string,
    decision: "approved" | "rejected",
    note?: string
  ) => Promise<void>;
  onRollbackApproval?: (approvalId: string) => Promise<void>;
}

type TimelineSegment =
  | { kind: "message"; message: ChatMessage }
  | { kind: "trace"; id: string; items: TraceStepItem[] };

function groupMessagesIntoSegments(
  messages: ChatMessage[],
  toolById: Map<string, ToolExecution>
): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let buffer: TraceStepItem[] = [];

  const flush = () => {
    if (buffer.length > 0) {
      segments.push({
        kind: "trace",
        id: `trace_${buffer[0].id}`,
        items: buffer,
      });
      buffer = [];
    }
  };

  for (const msg of messages) {
    if (msg.role === "thought") {
      buffer.push({
        kind: "thought",
        id: msg.id,
        summary: msg.thinkingSummary || "Reasoning",
        detail: msg.content,
      });
      continue;
    }

    if (msg.role === "tool" && msg.toolExecutionId) {
      const exec = toolById.get(msg.toolExecutionId);
      if (exec) {
        buffer.push({
          kind: "tool",
          id: msg.id,
          execution: exec,
        });
      }
      continue;
    }

    flush();
    segments.push({ kind: "message", message: msg });
  }

  flush();
  return segments;
}

export function ChatTimeline({
  messages,
  toolExecutions,
  approvals,
  role,
  streamingText,
  streamingItems,
  onDecideApproval,
  onRollbackApproval,
}: ChatTimelineProps) {
  const toolById = new Map(toolExecutions.map((t) => [t.id, t]));
  const approvalById = new Map(approvals.map((a) => [a.id, a]));
  const segments = groupMessagesIntoSegments(messages, toolById);

  return (
    <div className="space-y-3">
      {segments.map((seg) => {
        if (seg.kind === "trace") {
          return <WorkTraceDropdown key={seg.id} items={seg.items} />;
        }

        const msg = seg.message;

        if (msg.role === "user") {
          return (
            <div key={msg.id} className="flex justify-end pt-1">
              <div className="max-w-[82%] rounded-2xl border border-accent/20 bg-accent-soft px-4 py-3 text-sm text-ink">
                <Markdown content={msg.content} />
              </div>
            </div>
          );
        }

        if (msg.approvalId) {
          const apr = approvalById.get(msg.approvalId);
          if (apr) {
            return (
              <ApprovalCard
                key={msg.id}
                approval={apr}
                role={role}
                onDecide={onDecideApproval}
                onRollback={onRollbackApproval}
              />
            );
          }
        }

        if (msg.role === "system") {
          return (
            <div
              key={msg.id}
              className="rounded-2xl border border-rule bg-linen/35 p-4"
            >
              <Markdown content={msg.content} />
            </div>
          );
        }

        return (
          <div key={msg.id} className="space-y-1.5">
            {msg.thinkingSummary && (
              <ThinkingBlock
                summary={msg.thinkingSummary}
                steps={msg.thinkingSteps}
              />
            )}
            <div className="rounded-2xl border border-rule bg-paper p-4 shadow-2xs">
              <Markdown content={msg.content} />
            </div>
            {msg.visuals && <VisualBriefPanel visuals={msg.visuals} />}
            {msg.verification && (
              <VerificationBadge receipt={msg.verification} />
            )}
          </div>
        );
      })}

      {(streamingItems.length > 0 || streamingText) && (
        <div className="space-y-2">
          {streamingItems.length > 0 && (
            <WorkTraceDropdown items={streamingItems} isLive />
          )}
          {streamingText && (
            <div className="rounded-2xl border border-rule bg-paper p-4 shadow-2xs">
              <Markdown content={streamingText} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
