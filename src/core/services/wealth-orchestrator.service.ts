import { createHash } from "node:crypto";
import type {
  AdvisorRole,
  ApprovalRequest,
  ChatMessage,
  ToolExecution,
} from "../domain/conversation";
import type {
  AgentRuntimePort,
  CriticReviewPort,
  HitlResumeCheckpoint,
  ThreadLockPort,
  ToolRegistryPort,
} from "../ports/agent";
import type { DecisionLedgerPort } from "../ports/knowledge-loop";
import type {
  ConversationStorePort,
  InvestorRepositoryPort,
  MemoryStorePort,
} from "../ports/repositories";
import type { RunSnapshotStorePort } from "../ports/snapshots";
import {
  ApprovalGateService,
  extractExecutionSpecFromArgs,
} from "./approval-gate.service";
import { HistoryCompactorService } from "./history-compactor.service";
import { OutputVerificationService } from "./output-verification.service";
import { PiiSafetyGuardService } from "./pii-safety-guard.service";
import { PromptCompilerService } from "./prompt-compiler.service";
import { VisualBriefService } from "./visual-brief.service";

export interface WealthOrchestratorDeps {
  investors: InvestorRepositoryPort;
  memory: MemoryStorePort;
  conversations: ConversationStorePort;
  tools: ToolRegistryPort;
  runtime: AgentRuntimePort;
  locks: ThreadLockPort;
  promptCompiler: PromptCompilerService;
  historyCompactor: HistoryCompactorService;
  approvalGate?: ApprovalGateService;
  decisionLedger?: DecisionLedgerPort;
  snapshots?: RunSnapshotStorePort;
  outputVerifier?: OutputVerificationService;
  visualBrief?: VisualBriefService;
  critic?: CriticReviewPort;
}

function extractLatestMarketDate(
  toolOutputs: Array<{ toolName: string; output: unknown }>
): string | null {
  let latest: string | null = null;
  for (const { output } of toolOutputs) {
    if (!output || typeof output !== "object") continue;
    const rec = output as Record<string, unknown>;
    if (typeof rec.windowEnd === "string" && (!latest || rec.windowEnd > latest)) {
      latest = rec.windowEnd;
    }
    if (Array.isArray(rec.drivers)) {
      for (const d of rec.drivers) {
        if (
          d &&
          typeof d === "object" &&
          typeof (d as Record<string, unknown>).windowEnd === "string"
        ) {
          const dt = String((d as Record<string, unknown>).windowEnd);
          if (!latest || dt > latest) latest = dt;
        }
      }
    }
  }
  return latest;
}

/**
 * Orchestrates investor-scoped wealth intelligence turns:
 * lock acquisition -> context assembly -> approval gate / streaming -> audit & memory persistence.
 */
export class WealthOrchestratorService {
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly approvalGate: ApprovalGateService;

  constructor(private readonly deps: WealthOrchestratorDeps) {
    this.approvalGate =
      deps.approvalGate ??
      new ApprovalGateService({
        investors: deps.investors,
        memory: deps.memory,
        conversations: deps.conversations,
        locks: deps.locks,
      });
  }

  async submitPrompt(params: {
    investorId: string;
    threadId: string;
    text: string;
    role: AdvisorRole;
  }): Promise<{ runId: string; lockToken: string }> {
    if (params.role === "VIEWER") {
      throw new Error("FORBIDDEN_READ_ONLY: Viewer role cannot run research turns.");
    }

    const thread = this.deps.conversations.getThread(params.threadId);
    const context = this.deps.investors.loadContext(params.investorId, params.threadId);
    if (!thread || !context || thread.investorId !== context.profile.investorId) {
      throw new Error("NOT_FOUND: Investor thread not found.");
    }

    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const lockRes = this.deps.locks.acquire({
      threadId: thread.id,
      runId,
      role: params.role,
    });
    if (!lockRes.acquired) {
      throw new Error(
        `THREAD_LOCKED: Thread is currently running (${lockRes.holder.runId}).`
      );
    }

    const now = new Date().toISOString();
    this.deps.conversations.appendMessage(context.profile.investorId, {
      id: `msg_${Date.now()}_usr`,
      threadId: thread.id,
      role: "user",
      content: params.text.trim(),
      createdAt: now,
    });
    this.deps.conversations.updateThread(thread.id, {
      status: "running",
      lastPromptPreview: params.text.trim().slice(0, 140),
      lastActivityAt: now,
      turnCount: thread.turnCount + 1,
      activeLock: lockRes.lock,
    });
    this.deps.conversations.appendAudit({
      id: `aud_${Date.now()}`,
      actorRole: params.role,
      investorId: context.profile.investorId,
      investorName: context.profile.displayName,
      threadId: thread.id,
      action: "prompt.submitted",
      category: "prompt",
      metadata: { runId, provider: this.deps.runtime.providerName },
      createdAt: now,
    });

    const controller = new AbortController();
    this.activeControllers.set(runId, controller);

    void this.executeRun({
      runId,
      lockToken: lockRes.lock.lockToken,
      investorId: context.profile.investorId,
      investorSlug: context.profile.slug,
      threadId: thread.id,
      prompt: params.text.trim(),
      role: params.role,
      signal: controller.signal,
    });

    return { runId, lockToken: lockRes.lock.lockToken };
  }

  interruptRun(runId: string, threadId: string, role: AdvisorRole): void {
    const controller = this.activeControllers.get(runId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(runId);
    }
    const thread = this.deps.conversations.getThread(threadId);
    if (thread?.activeLock) {
      this.deps.locks.release(threadId, thread.activeLock.lockToken);
    }
    this.deps.conversations.updateThread(threadId, {
      status: "interrupted",
      activeLock: null,
    });
    this.deps.locks.publish(runId, {
      runId,
      threadId,
      investorId: thread?.investorId ?? "",
      type: "run.interrupted",
      payload: { interruptedBy: role },
    });
  }

  resolveApproval(params: {
    approvalId: string;
    decision: "approved" | "rejected";
    role: AdvisorRole;
    note?: string;
  }): { approval: ApprovalRequest; resumedRunId: string | null } {
    const { approval, responsePayload } = this.approvalGate.resolveApproval(params);
    const checkpoint = approval.resumeCheckpoint;
    if (!checkpoint) {
      return { approval, resumedRunId: null };
    }

    const context = this.deps.investors.loadContext(
      approval.investorId,
      approval.threadId
    );
    if (!context) {
      return { approval, resumedRunId: null };
    }

    const resumedRunId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const lockRes = this.deps.locks.acquire({
      threadId: approval.threadId,
      runId: resumedRunId,
      role: params.role,
    });
    if (!lockRes.acquired) {
      return { approval, resumedRunId: null };
    }

    const now = new Date().toISOString();
    this.deps.conversations.updateThread(approval.threadId, {
      status: "running",
      lastActivityAt: now,
      activeLock: lockRes.lock,
    });

    const controller = new AbortController();
    this.activeControllers.set(resumedRunId, controller);

    void this.executeRun({
      runId: resumedRunId,
      lockToken: lockRes.lock.lockToken,
      investorId: context.profile.investorId,
      investorSlug: context.profile.slug,
      threadId: approval.threadId,
      prompt:
        checkpoint.originalPrompt ||
        `Human ${params.decision} action: ${approval.actionTitle}`,
      role: params.role,
      signal: controller.signal,
      resumeApproval: {
        checkpoint,
        responsePayload,
      },
    });

    return { approval, resumedRunId };
  }

  rollbackApproval(params: {
    approvalId: string;
    role: AdvisorRole;
  }): ApprovalRequest {
    return this.approvalGate.rollbackPaperExecution(params);
  }

  private async executeRun(params: {
    runId: string;
    lockToken: string;
    investorId: string;
    investorSlug: string;
    threadId: string;
    prompt: string;
    role: AdvisorRole;
    signal: AbortSignal;
    resumeApproval?: {
      checkpoint: HitlResumeCheckpoint;
      responsePayload: Record<string, unknown>;
    };
  }): Promise<void> {
    const {
      runId,
      lockToken,
      investorId,
      investorSlug,
      threadId,
      prompt,
      signal,
      resumeApproval,
    } = params;
    const context = this.deps.investors.loadContext(investorId, threadId);
    if (!context) return;

    try {
      this.deps.locks.publish(runId, {
        runId,
        threadId,
        investorId,
        type: "run.started",
        payload: { provider: this.deps.runtime.providerName },
      });

      let stagedApproval = false;
      const stageActionTool = this.approvalGate.createStageActionTool({
        runId,
        threadId,
        profile: context.profile,
        onStaged: () => {
          stagedApproval = true;
        },
      });
      const tools = [...this.deps.tools.getToolsForInvestor(investorId), stageActionTool];
      const pastDecisions = this.deps.decisionLedger?.listDecisions(investorId) ?? [];
      const systemPrompt = this.deps.promptCompiler.compile(
        context,
        tools,
        prompt,
        pastDecisions
      );
      const priorMessages = this.deps.conversations.listMessages(threadId).slice(0, -1);
      const history = this.deps.historyCompactor.compact(priorMessages);

      let finalText = "";
      let pausedForApproval = false;
      const persistedThoughtRounds = new Set<number>();
      const rawToolOutputs: Array<{ toolName: string; output: unknown }> =
        resumeApproval
          ? [
              ...(resumeApproval.checkpoint.priorToolOutputs ?? []),
              {
                toolName: resumeApproval.checkpoint.pendingCall.name,
                output: resumeApproval.responsePayload,
              },
            ]
          : [];

      for await (const evt of this.deps.runtime.streamTurn({
        investorId,
        investorName: context.profile.displayName,
        systemPrompt,
        prompt,
        history,
        tools,
        resumeApproval,
        signal,
      })) {
        if (signal.aborted) return;

        if (evt.type === "approval_required") {
          pausedForApproval = true;
          stagedApproval = true;
          const args = evt.args;
          const fullCheckpoint: HitlResumeCheckpoint = {
            ...evt.checkpoint,
            originalPrompt: prompt,
            priorToolOutputs: rawToolOutputs,
          };
          this.approvalGate.stageApproval({
            runId,
            threadId,
            profile: context.profile,
            actionTitle: String(args.action_title || "Portfolio Action Preview"),
            targetSummary: String(
              args.target_summary || `${context.profile.displayName} Portfolio`
            ),
            sizingOrScope: String(args.sizing_or_scope || "Unspecified scope"),
            implications: String(
              args.implications ||
                "Requires explicit advisor/investor approval before execution."
            ),
            executionSpec: extractExecutionSpecFromArgs(args),
            resumeCheckpoint: fullCheckpoint,
          });
          // True HITL pause: exit immediately without writing a premature assistant response!
          return;
        } else if (evt.type === "thinking") {
          const thoughtId = `thg_${runId}_r${evt.round}`;
          this.deps.locks.publish(runId, {
            runId,
            threadId,
            investorId,
            type: "thinking.delta",
            payload: {
              thoughtId,
              round: evt.round,
              summary: evt.summary,
              detail: evt.detail ?? null,
              isFinal: Boolean(evt.isFinal),
            },
          });

          // Persist each completed round thought chronologically right before its tool calls
          if (evt.isFinal && !persistedThoughtRounds.has(evt.round)) {
            persistedThoughtRounds.add(evt.round);
            const now = new Date().toISOString();
            this.deps.conversations.appendMessage(investorId, {
              id: `msg_${Date.now()}_thg_r${evt.round}`,
              threadId,
              role: "thought",
              thinkingSummary: evt.summary,
              content: evt.detail ?? evt.summary,
              createdAt: now,
            });
          }
        } else if (evt.type === "tool_start") {
          const now = new Date().toISOString();
          const pendingExec: ToolExecution = {
            id: evt.callId,
            runId,
            threadId,
            investorId,
            category: evt.category,
            toolName: evt.toolName,
            status: "running",
            summary: `Running ${evt.toolName}`,
            inputPreview: JSON.stringify(evt.args, null, 2),
            outputPreview: "",
            startedAt: now,
          };
          this.deps.locks.publish(runId, {
            runId,
            threadId,
            investorId,
            type: "tool.started",
            payload: { toolExecution: pendingExec },
          });
        } else if (evt.type === "tool_result") {
          rawToolOutputs.push({ toolName: evt.toolName, output: evt.result });
          const now = new Date().toISOString();
          const exec: ToolExecution = {
            id: evt.callId || `tev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            runId,
            threadId,
            investorId,
            category: evt.category,
            toolName: evt.toolName,
            status: "completed",
            summary: `Executed ${evt.toolName} (${evt.durationMs}ms)`,
            inputPreview: JSON.stringify(evt.args, null, 2),
            outputPreview: JSON.stringify(
              this.deps.historyCompactor.compactToolPayload(evt.result, 2400),
              null,
              2
            ),
            durationMs: evt.durationMs,
            startedAt: now,
            completedAt: now,
          };
          this.deps.conversations.upsertToolExecution(investorId, exec);
          this.deps.conversations.appendMessage(investorId, {
            id: `msg_${Date.now()}_tool_${Math.random().toString(36).slice(2, 4)}`,
            threadId,
            role: "tool",
            toolExecutionId: exec.id,
            content: exec.summary,
            createdAt: now,
          });
          this.deps.locks.publish(runId, {
            runId,
            threadId,
            investorId,
            type: "tool.completed",
            payload: { toolExecution: exec },
          });
        } else if (evt.type === "text_delta") {
          finalText += evt.text;
          this.deps.locks.publish(runId, {
            runId,
            threadId,
            investorId,
            type: "message.delta",
            payload: { delta: evt.text },
          });
        } else if (evt.type === "completed") {
          finalText = evt.fullText || finalText;
        }
      }

      if (pausedForApproval) return;

      // Deterministic OWASP LLM02 / ASI03 / Financial Compliance boundary outside the LLM
      const safetyGuard = new PiiSafetyGuardService();
      const piiRedaction = safetyGuard.scanAndRedactPii(finalText, {
        redactEmails: true,
        redactPhones: true,
        redactInternalIds: true,
      });
      const safeFinalText = piiRedaction.redactedText;
      const complianceHits = safetyGuard.checkFinancialCompliance(safeFinalText);
      const crossTenantCheck = safetyGuard.checkCrossTenantLeak(
        safeFinalText,
        investorId,
        this.deps.investors.listProfiles()
      );

      const verifier = this.deps.outputVerifier ?? new OutputVerificationService();
      const baseVerification = verifier.verify({
        responseText: safeFinalText,
        userPrompt: prompt,
        investorContext: context,
        toolOutputs: rawToolOutputs,
      });

      const safetyWarnings: string[] = [];
      if (piiRedaction.hasPii) {
        safetyWarnings.push(
          `PII_REDACTED: Deterministically masked ${piiRedaction.findings.length} sensitive item(s) (${Array.from(new Set(piiRedaction.findings.map((f) => f.category))).join(", ")}).`
        );
      }
      for (const hit of complianceHits) {
        safetyWarnings.push(
          `COMPLIANCE_WARNING (${hit.rule}): Prohibited claim detected ("${hit.excerpt}").`
        );
      }
      if (crossTenantCheck.leaked) {
        safetyWarnings.push(
          `CROSS_TENANT_GUARD: Detected reference to unrelated investor(s): ${crossTenantCheck.leakedInvestors.join(", ")}.`
        );
      }
      const mergedWarnings = [
        ...baseVerification.dataQualityWarnings,
        ...safetyWarnings,
      ];
      const hardenedVerification =
        safetyWarnings.length > 0
          ? {
              ...baseVerification,
              status:
                complianceHits.length > 0 || crossTenantCheck.leaked
                  ? ("ungrounded" as const)
                  : baseVerification.status,
              dataQualityWarnings: mergedWarnings,
            }
          : baseVerification;

      let criticReview = null;
      if (this.deps.critic && rawToolOutputs.length > 0 && safeFinalText.length >= 300) {
        criticReview = await this.deps.critic.review({
          userPrompt: prompt,
          draftAnswer: safeFinalText,
          profile: context.profile,
          verifiedFacts: hardenedVerification.verifiedMatches.map((m) => ({
            claim: m.rawText,
            source: m.matchedTool,
          })),
          unverifiedClaims: hardenedVerification.unverifiedClaims.map((u) => u.rawText),
          dataWarnings: hardenedVerification.dataQualityWarnings,
          signal,
        });
      }

      const verification = { ...hardenedVerification, criticReview };
      const visualBriefSvc = this.deps.visualBrief ?? new VisualBriefService();
      const visuals = visualBriefSvc.extract({
        investorContext: context,
        toolOutputs: rawToolOutputs,
      });

      const finishedAt = new Date().toISOString();
      const assistantMsg: ChatMessage = {
        id: `msg_${Date.now()}_ast`,
        threadId,
        role: "assistant",
        content: safeFinalText || "Analysis completed.",
        verification,
        ...(visuals ? { visuals } : {}),
        createdAt: finishedAt,
      };
      this.deps.conversations.appendMessage(investorId, assistantMsg);
      this.deps.snapshots?.appendSnapshot({
        snapshotId: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        runId,
        threadId,
        investorId,
        investorName: context.profile.displayName,
        question: prompt,
        researchTimestamp: finishedAt,
        marketDataAsOf: extractLatestMarketDate(rawToolOutputs),
        investorProfileAsOf: context.profile.asOf,
        modelProvider: this.deps.runtime.providerName,
        promptHash: createHash("sha256")
          .update(systemPrompt)
          .digest("hex")
          .slice(0, 12),
        toolsExecuted: Array.from(new Set(rawToolOutputs.map((t) => t.toolName))),
        sourceUrls: verification.primarySourceUrls,
        verificationStatus: verification.status,
        groundingRatePct: verification.groundingRatePct,
        unverifiedCount: verification.unverifiedClaims.length,
        criticVerdict: verification.criticReview?.verdict ?? null,
        dataQualityWarnings: verification.dataQualityWarnings,
        answerExcerpt: (finalText || "").replace(/[#*`]/g, "").slice(0, 220),
      });
      this.deps.memory.appendMemory({
        investorSlug,
        section: "session_short_term",
        threadId,
        noteText: `Q: "${prompt.slice(0, 120)}" -> ${finalText.replace(/[#*`]/g, "").slice(0, 140)}`,
        actorLabel: params.role,
      });
      this.deps.conversations.updateThread(threadId, {
        status: stagedApproval ? "waiting_approval" : "completed",
        lastActivityAt: finishedAt,
        activeLock: null,
      });
      this.deps.locks.publish(runId, {
        runId,
        threadId,
        investorId,
        type: "run.completed",
        payload: { message: assistantMsg },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Run failed";
      this.deps.conversations.updateThread(threadId, {
        status: "failed",
        activeLock: null,
      });
      this.deps.locks.publish(runId, {
        runId,
        threadId,
        investorId,
        type: "run.failed",
        payload: { error: msg },
      });
    } finally {
      this.deps.locks.release(threadId, lockToken);
      this.activeControllers.delete(runId);
    }
  }
}
