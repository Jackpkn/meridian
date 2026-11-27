"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, PanelRight, ShieldCheck } from "lucide-react";
import type {
  ApprovalRequest,
  ChatMessage,
  ResearchThread,
  StreamEvent,
  ToolExecution,
} from "@/core/domain/conversation";
import type { InvestorContext } from "@/core/domain/investor";
import { useUiStore } from "@/store/ui-store";
import { useWorkspace } from "@/components/layout/app-shell";
import { StatusBadge } from "@/components/ui/badge";
import { InvestorDrawer } from "@/components/investors/investor-drawer";
import { ApprovalDock } from "./approval-dock";
import { ChatTimeline, type LiveTimelineItem } from "./chat-timeline";
import { PromptComposer } from "./prompt-composer";

interface ThreadDetailPayload {
  thread: ResearchThread;
  context: InvestorContext;
  messages: ChatMessage[];
  toolExecutions: ToolExecution[];
  approvals: ApprovalRequest[];
  runtimeProvider: string;
}

export function ThreadWorkspace({ threadId }: { threadId: string }) {
  const queryClient = useQueryClient();
  const { refresh } = useWorkspace();
  const { role, drawerOpen, toggleDrawer, composerDrafts, setComposerDraft } =
    useUiStore();

  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState("");
  const [streamingItems, setStreamingItems] = useState<LiveTimelineItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const query = useQuery({
    queryKey: ["thread-detail", threadId],
    queryFn: async () => {
      const res = await fetch(`/api/threads/${threadId}`);
      if (!res.ok) throw new Error("Thread not found");
      return res.json() as Promise<ThreadDetailPayload>;
    },
  });

  const refetchRef = useRef(query.refetch);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refetchRef.current = query.refetch;
    refreshRef.current = refresh;
  }, [query.refetch, refresh]);

  useEffect(() => {
    if (!activeRunId) return;
    const es = new EventSource(`/api/runs/${activeRunId}/events`);
    let disposed = false;

    const finalizeStream = async () => {
      es.close();
      await refetchRef.current();
      refreshRef.current();
      if (!disposed) {
        setActiveRunId(null);
        setStreamingText("");
        setStreamingItems([]);
      }
    };

    es.onmessage = (raw) => {
      try {
        const evt = JSON.parse(raw.data) as StreamEvent;
        if (evt.type === "thinking.delta") {
          const thoughtId = String(evt.payload.thoughtId ?? `thg_${evt.seq}`);
          const summary = String(evt.payload.summary ?? "Reasoning");
          const detail =
            typeof evt.payload.detail === "string" ? evt.payload.detail : undefined;
          const isFinal = Boolean(evt.payload.isFinal);

          setStreamingItems((prev) => {
            const withoutConnecting = prev.filter((i) => i.id !== "__connecting__");
            const idx = withoutConnecting.findIndex((i) => i.id === thoughtId);
            const nextItem: LiveTimelineItem = {
              kind: "thought",
              id: thoughtId,
              summary,
              detail,
              isLive: !isFinal,
            };
            if (idx >= 0) {
              const copy = [...withoutConnecting];
              copy[idx] = nextItem;
              return copy;
            }
            return [...withoutConnecting, nextItem];
          });
        } else if (evt.type === "tool.started" || evt.type === "tool.completed") {
          const exec = evt.payload.toolExecution as ToolExecution | undefined;
          if (exec) {
            setStreamingItems((prev) => {
              // Mark any prior live thought as settled when tool execution begins
              const settled = prev
                .filter((i) => i.id !== "__connecting__")
                .map((i) =>
                  i.kind === "thought" && i.isLive ? { ...i, isLive: false } : i
                );
              const idx = settled.findIndex((i) => i.id === exec.id);
              const nextTool: LiveTimelineItem = {
                kind: "tool",
                id: exec.id,
                execution: exec,
              };
              if (idx >= 0) {
                const copy = [...settled];
                copy[idx] = nextTool;
                return copy;
              }
              return [...settled, nextTool];
            });
          }
        } else if (evt.type === "message.delta") {
          setStreamingItems((prev) =>
            prev
              .filter((i) => i.id !== "__connecting__")
              .map((i) =>
                i.kind === "thought" && i.isLive ? { ...i, isLive: false } : i
              )
          );
          setStreamingText((prev) => prev + String(evt.payload.delta ?? ""));
        } else if (
          evt.type === "run.completed" ||
          evt.type === "approval.requested" ||
          evt.type === "run.interrupted" ||
          evt.type === "run.failed"
        ) {
          if (evt.type === "run.failed") {
            setErrorMsg(String(evt.payload.error ?? "Run failed"));
          }
          void finalizeStream();
        }
      } catch {
        // Ignore malformed SSE event
      }
    };

    es.onerror = () => {
      void finalizeStream();
    };

    return () => {
      disposed = true;
      es.close();
    };
  }, [activeRunId]);

  const draft = composerDrafts[threadId] ?? "";
  const detail = query.data;

  const handleSubmit = async () => {
    if (!draft.trim()) return;
    setErrorMsg(null);
    const res = await fetch(`/api/threads/${threadId}/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-advisor-role": role,
      },
      body: JSON.stringify({ text: draft }),
    });
    const data = (await res.json()) as { runId?: string; message?: string };
    if (!res.ok || !data.runId) {
      setErrorMsg(data.message || "Failed to start analysis.");
      return;
    }
    setComposerDraft(threadId, "");
    setStreamingText("");
    setStreamingItems([
      {
        kind: "thought",
        id: "__connecting__",
        summary: "Connecting to model…",
        isLive: true,
      },
    ]);
    setActiveRunId(data.runId);
    void query.refetch();
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
  };

  const handleInterrupt = async () => {
    if (!activeRunId) return;
    await fetch(`/api/runs/${activeRunId}/interrupt`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-advisor-role": role },
      body: JSON.stringify({ threadId }),
    });
  };

  const handleDecideApproval = async (
    approvalId: string,
    decision: "approved" | "rejected",
    note?: string
  ) => {
    const res = await fetch(`/api/approvals/${approvalId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-advisor-role": role },
      body: JSON.stringify({ decision, note }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      resumedRunId?: string | null;
    };
    if (res.ok && data.resumedRunId) {
      setStreamingText("");
      setStreamingItems([
        {
          kind: "thought",
          id: "__connecting__",
          summary:
            decision === "approved"
              ? "Continuing with your approval…"
              : "Adapting to your rejection…",
          isLive: true,
        },
      ]);
      setActiveRunId(data.resumedRunId);
    }
    void query.refetch();
    void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
    void queryClient.invalidateQueries({ queryKey: ["investor-valuation"] });
    refresh();
  };

  const handleRollbackApproval = async (approvalId: string) => {
    const res = await fetch(`/api/approvals/${approvalId}/rollback`, {
      method: "POST",
      headers: { "x-advisor-role": role },
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setErrorMsg(data.message || "Failed to rollback paper trade.");
      return;
    }
    void query.refetch();
    void queryClient.invalidateQueries({ queryKey: ["opportunity-monitor"] });
    void queryClient.invalidateQueries({ queryKey: ["investor-valuation"] });
    refresh();
  };

  const handleUploadFile = async (file: File) => {
    if (!detail) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(
      `/api/investors/${detail.context.profile.investorId}/files`,
      { method: "POST", headers: { "x-advisor-role": role }, body: fd }
    );
    if (res.ok) void query.refetch();
  };

  if (query.isLoading || !detail) {
    return (
      <div className="flex-1 p-6 text-xs text-muted-ink">
        Loading investor intelligence desk...
      </div>
    );
  }

  const { profile } = detail.context;
  const pendingApprovals = detail.approvals.filter(
    (a) => a.state === "pending"
  );
  const starterPrompts = [
    `Why did Gold fall recently? Filter primary sources vs. retail noise, verify live prices & FRED macro data, run factor attribution, and assess impact on ${profile.displayName}.`,
    `Screen the investment universe for ${profile.displayName} and evaluate buying $15,000 of GLD vs. Cash/SGOV or broad ETFs. Check ETF look-through coverage too.`,
    `Evaluate adding $50,000 of BTC for ${profile.displayName} against hard exclusions, concentration caps, and emergency runway.`,
  ];

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-rule px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-sm font-semibold text-ink truncate">
              {profile.displayName}
            </h1>
            <span className="text-xs text-muted-ink truncate hidden sm:inline">
              · {detail.thread.title}
            </span>
            <StatusBadge status={detail.thread.status} />
          </div>
          <div className="flex items-center gap-1.5">
            <a
              href={`/api/threads/${threadId}/memo?format=html`}
              target="_blank"
              rel="noopener noreferrer"
              title="Open print-ready Investment Committee Brief (Save as PDF)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-linen/50 px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-linen"
            >
              <FileText className="h-3.5 w-3.5 text-accent" />
              <span className="hidden md:inline">IC Brief</span>
            </a>
            <a
              href={`/api/threads/${threadId}/memo?format=markdown`}
              title="Download Investment Brief as Markdown"
              className="inline-flex items-center rounded-lg border border-rule bg-linen/50 p-1.5 text-xs text-muted-ink hover:bg-linen hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={toggleDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-linen/50 px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-linen"
            >
              <PanelRight className="h-3.5 w-3.5" />
              <span>Profile &amp; skills.md</span>
            </button>
          </div>
        </header>

        {/* Timeline */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {starterPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setComposerDraft(threadId, p)}
                  className="rounded-xl border border-rule bg-linen/30 p-3 text-left text-xs text-ink/90 hover:border-accent/40 hover:bg-accent-soft/45 transition-colors"
                >
                  <div className="flex items-center gap-1.5 font-medium text-ink mb-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                    <span>Quick Scenario</span>
                  </div>
                  <p className="line-clamp-2 text-muted-ink">{p}</p>
                </button>
              ))}
            </div>

            <ChatTimeline
              messages={detail.messages}
              toolExecutions={detail.toolExecutions}
              approvals={detail.approvals}
              role={role}
              streamingText={streamingText}
              streamingItems={streamingItems}
              onDecideApproval={handleDecideApproval}
              onRollbackApproval={handleRollbackApproval}
            />
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer & Docked Pending Approvals */}
        <div className="shrink-0 px-4 pb-4 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-2">
            {errorMsg && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}
            <ApprovalDock
              approvals={pendingApprovals}
              role={role}
              onDecide={handleDecideApproval}
            />
            <PromptComposer
              investorName={profile.displayName}
              value={draft}
              role={role}
              isRunning={Boolean(activeRunId)}
              onChange={(text) => setComposerDraft(threadId, text)}
              onSubmit={handleSubmit}
              onInterrupt={handleInterrupt}
              onUploadFile={handleUploadFile}
            />
          </div>
        </div>
      </div>

      {drawerOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={toggleDrawer}
            className="fixed inset-0 z-30 bg-ink/35 backdrop-blur-xs lg:hidden"
          />
          <div className="fixed inset-y-0 right-0 z-40 w-[min(92vw,24rem)] shadow-xl lg:static lg:z-auto lg:w-96 lg:shadow-none shrink-0">
            <InvestorDrawer
              context={detail.context}
              role={role}
              onSaved={() => void query.refetch()}
              onClose={toggleDrawer}
            />
          </div>
        </>
      )}
    </div>
  );
}
