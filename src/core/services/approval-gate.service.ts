import type {
  AdvisorRole,
  ApprovalRequest,
  PaperExecutionSpec,
} from "../domain/conversation";
import { PaperExecutionSpecSchema } from "../domain/conversation";
import type { InvestorProfile } from "../domain/investor";
import type {
  HitlResumeCheckpoint,
  ScopedTool,
  ThreadLockPort,
} from "../ports/agent";
import type {
  ConversationStorePort,
  InvestorRepositoryPort,
  MemoryStorePort,
} from "../ports/repositories";
import { PaperExecutionService } from "./paper-execution.service";

export interface ApprovalGateDeps {
  investors: InvestorRepositoryPort;
  memory: MemoryStorePort;
  conversations: ConversationStorePort;
  locks: ThreadLockPort;
  paperExecution?: PaperExecutionService;
}

export interface StageApprovalInput {
  runId: string;
  threadId: string;
  profile: InvestorProfile;
  actionTitle: string;
  targetSummary: string;
  sizingOrScope: string;
  implications: string;
  executionSpec?: PaperExecutionSpec;
  resumeCheckpoint?: HitlResumeCheckpoint;
}

export interface ResolvedApprovalOutcome {
  approval: ApprovalRequest;
  responsePayload: Record<string, unknown>;
}

export function extractExecutionSpecFromArgs(
  args: Record<string, unknown>
): PaperExecutionSpec | undefined {
  const rawKind = typeof args.execution_kind === "string" ? args.execution_kind.trim() : "";
  if (!rawKind) return undefined;
  const parsed = PaperExecutionSpecSchema.safeParse({
    kind: rawKind,
    symbol: typeof args.symbol === "string" && args.symbol.trim() ? args.symbol.trim().toUpperCase() : undefined,
    fromSymbol:
      typeof args.from_symbol === "string" && args.from_symbol.trim()
        ? args.from_symbol.trim().toUpperCase()
        : undefined,
    toSymbol:
      typeof args.to_symbol === "string" && args.to_symbol.trim()
        ? args.to_symbol.trim().toUpperCase()
        : undefined,
    amountUsd:
      typeof args.amount_usd === "number" && Number.isFinite(args.amount_usd)
        ? args.amount_usd
        : undefined,
    assetClass:
      typeof args.asset_class === "string" && args.asset_class.trim()
        ? args.asset_class.trim()
        : undefined,
    name: typeof args.asset_name === "string" && args.asset_name.trim() ? args.asset_name.trim() : undefined,
    newReviewTrigger:
      typeof args.new_review_trigger === "string" && args.new_review_trigger.trim()
        ? args.new_review_trigger.trim()
        : undefined,
  });
  return parsed.success ? parsed.data : undefined;
}

/**
 * Enforces Meridian's controlled execution boundary via official Gemini API Human-in-the-Loop:
 * marks `stage_portfolio_action` with `requiresApproval: true` so the runtime intercepts the
 * `functionCall`, checkpoints the conversation (preserving `thoughtSignature`), pauses cleanly,
 * and resumes with a matching `functionResponse(id, name, response)` once the human decides.
 * Upon approval, any structured `executionSpec` is deterministically applied to the investor's
 * paper ledger with a full before/after audit manifest.
 */
export class ApprovalGateService {
  private readonly paperExecution: PaperExecutionService;

  constructor(private readonly deps: ApprovalGateDeps) {
    this.paperExecution = deps.paperExecution ?? new PaperExecutionService();
  }

  createStageActionTool(params: {
    runId: string;
    threadId: string;
    profile: InvestorProfile;
    onStaged: (approval: ApprovalRequest) => void;
  }): ScopedTool {
    return {
      name: "stage_portfolio_action",
      category: "portfolio",
      requiresApproval: true,
      description:
        "Propose any trade, buy/sell order, portfolio rebalance, or mandate/trigger change for explicit human approval. Calling this tool PAUSES execution immediately until the investor clicks Approve or Reject, then resumes with their exact decision and note. Always populate execution_kind and the structured trade/trigger fields so approval deterministically updates the investor's paper ledger.",
      inputSchema: {
        type: "object",
        properties: {
          action_title: {
            type: "string",
            description: "Concise title of the proposed action (e.g. 'Rebalance $25,000 CASH to SGOV').",
          },
          target_summary: {
            type: "string",
            description: "Instrument, sleeve, or mandate rule affected.",
          },
          sizing_or_scope: {
            type: "string",
            description: "Exact USD amount, weight change, or rule adjustment.",
          },
          implications: {
            type: "string",
            description:
              "Suitability check outcome, tax/cost impact, runway/cap impact, and key risks for human review.",
          },
          execution_kind: {
            type: "string",
            enum: ["buy", "sell", "rebalance", "update_trigger", "advisory_only"],
            description:
              "Structured paper-ledger mutation executed upon approval: 'buy' (from CASH), 'sell' (to CASH), 'rebalance' (from_symbol -> to_symbol), 'update_trigger', or 'advisory_only'.",
          },
          symbol: {
            type: "string",
            description: "Target ticker for buy/sell (e.g. GLD, NVDA, SGOV).",
          },
          from_symbol: {
            type: "string",
            description: "Source ticker for rebalance/sell (e.g. CASH or NVDA).",
          },
          to_symbol: {
            type: "string",
            description: "Destination ticker for rebalance/buy (e.g. SGOV or IAU).",
          },
          amount_usd: {
            type: "number",
            description: "Exact USD notional amount for buy, sell, or rebalance.",
          },
          asset_class: {
            type: "string",
            description: "Optional asset class when adding a new holding.",
          },
          asset_name: {
            type: "string",
            description: "Optional display name when adding a new holding.",
          },
          new_review_trigger: {
            type: "string",
            description: "Complete replacement nextReviewTrigger string when execution_kind is 'update_trigger'.",
          },
        },
        required: [
          "action_title",
          "target_summary",
          "sizing_or_scope",
          "implications",
        ],
      },
      // Fallback execute path for runtimes that don't natively emit `approval_required`
      execute: async (args) => {
        const approval = this.stageApproval({
          runId: params.runId,
          threadId: params.threadId,
          profile: params.profile,
          actionTitle: String(args.action_title || "Portfolio Action Preview"),
          targetSummary: String(
            args.target_summary || `${params.profile.displayName} Portfolio`
          ),
          sizingOrScope: String(args.sizing_or_scope || "Unspecified scope"),
          implications: String(
            args.implications ||
              "Requires explicit advisor/investor approval before execution."
          ),
          executionSpec: extractExecutionSpecFromArgs(args),
        });
        params.onStaged(approval);
        return {
          status: "staged_for_human_approval",
          approvalId: approval.id,
          actionTitle: approval.actionTitle,
          targetSummary: approval.targetSummary,
          sizingOrScope: approval.sizingOrScope,
          implications: approval.implications,
          state: approval.state,
          note: "Live broker execution is disabled; approval card has been published to the user.",
        };
      },
    };
  }

  stageApproval(params: StageApprovalInput): ApprovalRequest {
    const now = new Date().toISOString();
    const approval: ApprovalRequest = {
      id: `apr_${Date.now()}`,
      runId: params.runId,
      threadId: params.threadId,
      investorId: params.profile.investorId,
      actionTitle: params.actionTitle,
      targetSummary: params.targetSummary,
      sizingOrScope: params.sizingOrScope,
      implications: params.implications,
      state: "pending",
      requestedAt: now,
      ...(params.executionSpec ? { executionSpec: params.executionSpec } : {}),
      ...(params.resumeCheckpoint
        ? { resumeCheckpoint: params.resumeCheckpoint }
        : {}),
    };

    this.deps.conversations.upsertApproval(approval);
    this.deps.conversations.appendMessage(params.profile.investorId, {
      id: `msg_${Date.now()}_gate`,
      threadId: params.threadId,
      role: "system",
      approvalId: approval.id,
      content: `Paused for explicit approval before staging: **${approval.actionTitle}**.`,
      createdAt: now,
    });
    this.deps.conversations.updateThread(params.threadId, {
      status: "waiting_approval",
      lastActivityAt: now,
      activeLock: null,
    });
    this.deps.locks.publish(params.runId, {
      runId: params.runId,
      threadId: params.threadId,
      investorId: params.profile.investorId,
      type: "approval.requested",
      payload: { approval },
    });

    return approval;
  }

  resolveApproval(params: {
    approvalId: string;
    decision: "approved" | "rejected";
    role: AdvisorRole;
    note?: string;
  }): ResolvedApprovalOutcome {
    if (params.role === "VIEWER") {
      throw new Error("FORBIDDEN_READ_ONLY: Viewer role cannot decide approvals.");
    }
    const approval = this.deps.conversations.getApproval(params.approvalId);
    if (!approval) {
      throw new Error(`APPROVAL_NOT_FOUND: ${params.approvalId}`);
    }
    if (approval.state !== "pending") {
      return {
        approval,
        responsePayload: {
          status: approval.state === "approved" ? "approved_by_human" : "rejected_by_human",
          decision: approval.state,
          approvalId: approval.id,
          actionTitle: approval.actionTitle,
          executionSummary: approval.executionSummary ?? null,
        },
      };
    }

    const decidedAt = new Date().toISOString();
    const profile = this.deps.investors.findByIdOrSlug(approval.investorId);
    let manifestPath: string | undefined;
    let executionSummary: string | undefined;
    let beforeProfileSnapshot: InvestorProfile | undefined;
    let paperExecutionPayload: Record<string, unknown> | null = null;

    if (profile && params.decision === "approved") {
      let beforeAudit: Record<string, unknown> = {
        approvalId: approval.id,
        state: "pending",
      };
      let afterAudit: Record<string, unknown> = {
        state: "approved",
        note: params.note ?? null,
        decidedAt,
      };

      if (approval.executionSpec && approval.executionSpec.kind !== "advisory_only") {
        const preSnapshot = structuredClone(profile);
        const execResult = this.paperExecution.applyExecution(
          profile,
          approval.executionSpec
        );
        executionSummary = execResult.summary;
        if (execResult.executed && this.deps.investors.saveProfile) {
          beforeProfileSnapshot = preSnapshot;
          this.deps.investors.saveProfile(execResult.updatedProfile);
        }
        beforeAudit = {
          ...beforeAudit,
          portfolioBefore: execResult.beforeSnapshot,
        };
        afterAudit = {
          ...afterAudit,
          paperExecuted: execResult.executed,
          executionSummary: execResult.summary,
          portfolioAfter: execResult.afterSnapshot,
          warnings: execResult.warnings,
        };
        paperExecutionPayload = {
          executed: execResult.executed,
          kind: execResult.kind,
          summary: execResult.summary,
          newTotalValueUsd: execResult.afterSnapshot.totalValue,
          newLiquidCashUsd: execResult.afterSnapshot.liquidCash,
          newReviewTrigger: execResult.afterSnapshot.nextReviewTrigger,
          updatedHoldings: execResult.afterSnapshot.holdings,
          warnings: execResult.warnings,
        };
      }

      manifestPath = this.deps.memory.writeAuditManifest({
        investorSlug: profile.slug,
        action: `approval_${approval.actionTitle}`,
        before: beforeAudit,
        after: afterAudit,
      });
      this.deps.memory.appendMemory({
        investorSlug: profile.slug,
        section: "research_note",
        noteText: `${executionSummary ? `Paper executed: ${executionSummary}` : `Approved preview: ${approval.actionTitle} (${approval.sizingOrScope})`}${params.note ? ` — ${params.note}` : ""}`,
        actorLabel: params.role,
      });
    }

    const updated: ApprovalRequest = {
      ...approval,
      state: params.decision,
      decidedAt,
      decidedByRole: params.role,
      decisionNote: params.note,
      ...(executionSummary ? { executionSummary } : {}),
      ...(beforeProfileSnapshot ? { beforeProfileSnapshot } : {}),
    };
    this.deps.conversations.upsertApproval(updated);

    const responsePayload: Record<string, unknown> =
      params.decision === "approved"
        ? {
            status: "approved_by_human",
            decision: "approved",
            decidedByRole: params.role,
            decidedAt,
            approvalId: approval.id,
            actionTitle: approval.actionTitle,
            targetSummary: approval.targetSummary,
            sizingOrScope: approval.sizingOrScope,
            implications: approval.implications,
            advisorNote: params.note || "No additional note",
            auditManifestPath: manifestPath || "recorded",
            executionMode: paperExecutionPayload?.executed
              ? "paper_ledger_updated_live_broker_disabled"
              : "advisory_preview_recorded_live_broker_disabled",
            paperExecution: paperExecutionPayload,
            nextStepGuidance: paperExecutionPayload?.executed
              ? "The investor approved this action and Meridian deterministically updated their paper portfolio ledger (with full before/after audit manifest). Confirm the exact updated cash/weights/trigger, log any open thesis in knowledge_loop if appropriate, and clearly note that live broker routing remains disabled."
              : "The investor approved this proposal and the signed audit manifest is recorded. Execute any remaining authorized updates (such as logging the thesis in knowledge_loop or updating living memory) and confirm the exact post-decision status.",
          }
        : {
            status: "rejected_by_human",
            decision: "rejected",
            decidedByRole: params.role,
            decidedAt,
            approvalId: approval.id,
            actionTitle: approval.actionTitle,
            targetSummary: approval.targetSummary,
            sizingOrScope: approval.sizingOrScope,
            advisorNote: params.note || "No reason specified",
            reason:
              params.note || "User denied permission to execute this action.",
            portfolioChangesMade: false,
            nextStepGuidance:
              "The investor rejected this proposal with zero portfolio or rule changes. Respect the rejection cleanly, address any advisor note or alternative sizing they provided, and ask how they want to proceed.",
          };

    // Only emit a static fallback message for legacy approvals without a HITL resume checkpoint;
    // when resumeCheckpoint exists, Gemini resumes live via official functionResponse!
    if (!approval.resumeCheckpoint) {
      this.deps.conversations.updateThread(approval.threadId, {
        status: params.decision === "approved" ? "completed" : "idle",
        lastActivityAt: decidedAt,
      });
      this.deps.conversations.appendMessage(approval.investorId, {
        id: `msg_${Date.now()}_apr`,
        threadId: approval.threadId,
        role: "assistant",
        content:
          params.decision === "approved"
            ? `**Approval Recorded (${params.role})** — ${executionSummary ?? `Confirmed preview for **${approval.targetSummary}** (${approval.sizingOrScope}).`}\n\n- Live broker execution remains disabled; signed audit manifest saved${manifestPath ? ` at \`${manifestPath}\`` : ""}.`
            : `**Proposal Rejected (${params.role})** — Cancelled **${approval.actionTitle}** with zero portfolio changes.${params.note ? `\n\n- **Note:** ${params.note}` : ""}`,
        createdAt: decidedAt,
      });
    }

    this.deps.locks.publish(approval.runId, {
      runId: approval.runId,
      threadId: approval.threadId,
      investorId: approval.investorId,
      type: "approval.resolved",
      payload: { approval: updated },
    });

    this.deps.conversations.appendAudit({
      id: `aud_${Date.now()}`,
      actorRole: params.role,
      investorId: approval.investorId,
      investorName: profile?.displayName,
      threadId: approval.threadId,
      action: `approval.${params.decision}`,
      category: "approval",
      metadata: {
        approvalId: approval.id,
        manifestPath: manifestPath ?? null,
        paperExecuted: Boolean(paperExecutionPayload?.executed),
      },
      createdAt: decidedAt,
    });

    return { approval: updated, responsePayload };
  }

  rollbackPaperExecution(params: {
    approvalId: string;
    role: AdvisorRole;
  }): ApprovalRequest {
    if (params.role === "VIEWER") {
      throw new Error("FORBIDDEN_READ_ONLY: Viewer role cannot rollback paper executions.");
    }
    const approval = this.deps.conversations.getApproval(params.approvalId);
    if (!approval) {
      throw new Error(`APPROVAL_NOT_FOUND: ${params.approvalId}`);
    }
    if (approval.state !== "approved" || !approval.beforeProfileSnapshot) {
      throw new Error("ROLLBACK_UNAVAILABLE: No executed paper-ledger snapshot found for this approval.");
    }
    if (approval.rolledBackAt) {
      return approval;
    }

    const current = this.deps.investors.findByIdOrSlug(approval.investorId);
    const restored = this.deps.investors.saveProfile
      ? this.deps.investors.saveProfile(approval.beforeProfileSnapshot)
      : approval.beforeProfileSnapshot;

    const rolledBackAt = new Date().toISOString();
    const manifestPath = this.deps.memory.writeAuditManifest({
      investorSlug: restored.slug,
      action: `rollback_${approval.actionTitle}`,
      before: {
        approvalId: approval.id,
        totalValue: current?.portfolio.totalValue ?? null,
        liquidCash: current?.portfolio.liquidCash ?? null,
        nextReviewTrigger: current?.nextReviewTrigger ?? null,
      },
      after: {
        rolledBackAt,
        rolledBackByRole: params.role,
        totalValue: restored.portfolio.totalValue,
        liquidCash: restored.portfolio.liquidCash,
        nextReviewTrigger: restored.nextReviewTrigger,
      },
    });

    this.deps.memory.appendMemory({
      investorSlug: restored.slug,
      section: "research_note",
      noteText: `Rolled back paper execution: ${approval.actionTitle} (restored liquid cash to $${restored.portfolio.liquidCash.toLocaleString("en-US")}).`,
      actorLabel: params.role,
    });

    const updated: ApprovalRequest = {
      ...approval,
      rolledBackAt,
      rolledBackByRole: params.role,
    };
    this.deps.conversations.upsertApproval(updated);

    this.deps.conversations.appendAudit({
      id: `aud_${Date.now()}_rb`,
      actorRole: params.role,
      investorId: restored.investorId,
      investorName: restored.displayName,
      threadId: approval.threadId,
      action: "approval.rollback",
      category: "approval",
      metadata: {
        approvalId: approval.id,
        manifestPath,
        restoredLiquidCash: restored.portfolio.liquidCash,
      },
      createdAt: rolledBackAt,
    });

    return updated;
  }
}
