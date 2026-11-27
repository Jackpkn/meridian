import { z } from "zod";
import type { HitlResumeCheckpoint } from "../ports/agent";
import type { InvestorProfile } from "./investor";
import type { VerificationReceipt } from "./verification";
import type { AssistantVisualBrief } from "./visuals";

export const AdvisorRoleSchema = z.enum(["ADMIN", "ADVISOR", "VIEWER"]);
export type AdvisorRole = z.infer<typeof AdvisorRoleSchema>;

export type ThreadStatus =
  | "idle"
  | "running"
  | "waiting_approval"
  | "completed"
  | "interrupted"
  | "failed";

export type ApprovalState = "pending" | "approved" | "rejected";

export type ToolCategory =
  | "portfolio"
  | "memory"
  | "evidence"
  | "market_data"
  | "quant";

export interface ThreadLock {
  runId: string;
  role: AdvisorRole;
  lockToken: string;
  acquiredAt: string;
  expiresAt: string;
}

export interface ResearchThread {
  id: string;
  investorId: string;
  title: string;
  status: ThreadStatus;
  lastPromptPreview: string;
  lastActivityAt: string;
  turnCount: number;
  pinned?: boolean;
  activeLock?: ThreadLock | null;
}

export interface ToolExecution {
  id: string;
  runId: string;
  threadId: string;
  investorId: string;
  category: ToolCategory;
  toolName: string;
  status: "running" | "completed" | "waiting_approval" | "denied" | "failed";
  summary: string;
  inputPreview: string;
  outputPreview: string;
  durationMs?: number;
  startedAt: string;
  completedAt?: string;
}

export const PaperExecutionSpecSchema = z.object({
  kind: z.enum([
    "buy",
    "sell",
    "rebalance",
    "update_trigger",
    "update_constraints",
    "advisory_only",
  ]),
  symbol: z.string().optional(),
  fromSymbol: z.string().optional(),
  toSymbol: z.string().optional(),
  amountUsd: z.number().nonnegative().optional(),
  assetClass: z.string().optional(),
  name: z.string().optional(),
  newReviewTrigger: z.string().optional(),
  constraintPatch: z
    .object({
      minEmergencyRunwayMonths: z.number().min(0).optional(),
      maxSingleStockPct: z.number().min(0).max(100).optional(),
      maxCommoditiesPct: z.number().min(0).max(100).optional(),
      maxCryptoPct: z.number().min(0).max(100).optional(),
      exclusions: z.array(z.string()).optional(),
    })
    .optional(),
});

export type PaperExecutionSpec = z.infer<typeof PaperExecutionSpecSchema>;

export interface ApprovalRequest {
  id: string;
  runId: string;
  threadId: string;
  investorId: string;
  toolExecutionId?: string;
  actionTitle: string;
  targetSummary: string;
  sizingOrScope: string;
  implications: string;
  state: ApprovalState;
  requestedAt: string;
  decidedAt?: string;
  decidedByRole?: AdvisorRole;
  decisionNote?: string;
  /** Structured paper-ledger or mandate mutation spec executed deterministically upon approval. */
  executionSpec?: PaperExecutionSpec;
  /** Human-readable summary of the executed paper-ledger update (after approval). */
  executionSummary?: string;
  /** Full profile snapshot captured right before paper execution so advisors can 1-click rollback. */
  beforeProfileSnapshot?: InvestorProfile;
  /** ISO timestamp if the executed paper trade was later rolled back. */
  rolledBackAt?: string;
  /** Role that initiated the paper-trade rollback. */
  rolledBackByRole?: AdvisorRole;
  /** Official Gemini HITL checkpoint persisted while paused on an intercepted functionCall. */
  resumeCheckpoint?: HitlResumeCheckpoint;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  role: "user" | "assistant" | "system" | "tool" | "thought";
  content: string;
  thinkingSummary?: string;
  thinkingSteps?: string[];
  toolExecutionId?: string;
  approvalId?: string;
  verification?: VerificationReceipt;
  visuals?: AssistantVisualBrief;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorRole: AdvisorRole;
  investorId?: string;
  investorName?: string;
  threadId?: string;
  action: string;
  category: "prompt" | "tool" | "approval" | "memory" | "lock";
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export type StreamEventType =
  | "run.started"
  | "thinking.delta"
  | "tool.started"
  | "tool.completed"
  | "message.delta"
  | "approval.requested"
  | "approval.resolved"
  | "run.completed"
  | "run.interrupted"
  | "run.failed";

export interface StreamEvent {
  id: string;
  seq: number;
  runId: string;
  threadId: string;
  investorId: string;
  type: StreamEventType;
  timestamp: string;
  payload: Record<string, unknown>;
}

export const SubmitPromptSchema = z.object({
  text: z.string().min(1, "Prompt cannot be empty").max(8000),
});

export const ApprovalDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().max(500).optional(),
});
