import type { AdvisorRole, ApprovalRequest } from "../domain/conversation";
import type { InvestorProfile } from "../domain/investor";
import type { ScopedTool, ThreadLockPort } from "../ports/agent";
import type {
  ConversationStorePort,
  InvestorRepositoryPort,
  MemoryStorePort,
} from "../ports/repositories";

export interface ApprovalGateDeps {
  investors: InvestorRepositoryPort;
  memory: MemoryStorePort;
  conversations: ConversationStorePort;
  locks: ThreadLockPort;
}

export interface StageApprovalInput {
  runId: string;
  threadId: string;
  profile: InvestorProfile;
  actionTitle: string;
  targetSummary: string;
  sizingOrScope: string;
  implications: string;
}

/**
 * Enforces Meridian's controlled execution boundary without brittle regexes:
 * provides the `stage_portfolio_action` scoped tool so the frontier model stages
 * trade/rebalance/mandate proposals for explicit human approval + signed audit manifests.
 */
export class ApprovalGateService {
  constructor(private readonly deps: ApprovalGateDeps) {}

  createStageActionTool(params: {
    runId: string;
    threadId: string;
    profile: InvestorProfile;
    onStaged: (approval: ApprovalRequest) => void;
  }): ScopedTool {
    return {
      name: "stage_portfolio_action",
      category: "portfolio",
      description:
        "Stage any requested trade, buy/sell order, portfolio rebalance, or risk-constraint/exclusion change as an explicit human-approval preview card. Call this whenever the user asks to execute an order or mutate portfolio/mandate settings; never execute directly.",
      inputSchema: {
        type: "object",
        properties: {
          action_title: {
            type: "string",
            description: "Concise title of the proposed action (e.g. 'Buy $15,000 IAU').",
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
              "Suitability check outcome, runway/cap impact, and key risks for human review.",
          },
        },
        required: [
          "action_title",
          "target_summary",
          "sizing_or_scope",
          "implications",
        ],
      },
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
        });
        params.onStaged(approval);
        return {
          status: "staged_for_human_approval",
          approvalId: approval.id,
          actionTitle: approval.actionTitle,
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
  }): ApprovalRequest {
    if (params.role === "VIEWER") {
      throw new Error("FORBIDDEN_READ_ONLY: Viewer role cannot decide approvals.");
    }
    const approval = this.deps.conversations.getApproval(params.approvalId);
    if (!approval) {
      throw new Error(`APPROVAL_NOT_FOUND: ${params.approvalId}`);
    }
    if (approval.state !== "pending") return approval;

    const decidedAt = new Date().toISOString();
    const updated: ApprovalRequest = {
      ...approval,
      state: params.decision,
      decidedAt,
      decidedByRole: params.role,
      decisionNote: params.note,
    };
    this.deps.conversations.upsertApproval(updated);

    const profile = this.deps.investors.findByIdOrSlug(approval.investorId);
    let manifestPath: string | undefined;
    if (profile && params.decision === "approved") {
      manifestPath = this.deps.memory.writeAuditManifest({
        investorSlug: profile.slug,
        action: `approval_${approval.actionTitle}`,
        before: { approvalId: approval.id, state: "pending" },
        after: { state: "approved", note: params.note ?? null, decidedAt },
      });
      this.deps.memory.appendMemory({
        investorSlug: profile.slug,
        section: "research_note",
        noteText: `Approved preview: ${approval.actionTitle} (${approval.sizingOrScope})${params.note ? ` — ${params.note}` : ""}`,
        actorLabel: params.role,
      });
    }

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
          ? `**Approval Recorded (${params.role})** — Confirmed preview for **${approval.targetSummary}** (${approval.sizingOrScope}).\n\n- Live broker execution remains disabled in v1; audit manifest saved${manifestPath ? ` at \`${manifestPath}\`` : ""}.`
          : `**Proposal Rejected (${params.role})** — Cancelled **${approval.actionTitle}** with zero portfolio changes.${params.note ? `\n\n- **Note:** ${params.note}` : ""}`,
      createdAt: decidedAt,
    });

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
      metadata: { approvalId: approval.id, manifestPath: manifestPath ?? null },
      createdAt: decidedAt,
    });

    return updated;
  }
}
