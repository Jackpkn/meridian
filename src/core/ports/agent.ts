import type { AdvisorRole, StreamEvent, ThreadLock, ToolCategory } from "../domain/conversation";
import type { InvestorProfile } from "../domain/investor";
import type { CriticReview } from "../domain/verification";

export interface HitlResumeCheckpoint {
  /** Exact serialized provider conversation contents (Gemini Content[] preserving thoughtSignature & functionCall). */
  contents: unknown[];
  /** The exact intercepted functionCall waiting on human approval/rejection. */
  pendingCall: {
    id?: string;
    name: string;
    args: Record<string, unknown>;
  };
  /** Any read-only sibling functionResponse parts from the same round so 1:1 call/response count holds. */
  siblingResponseParts: unknown[];
  /** Original prompt & tool outputs collected prior to pausing (for post-resume verification & visuals). */
  originalPrompt?: string;
  priorToolOutputs?: Array<{ toolName: string; output: unknown }>;
}

export interface ScopedTool {
  name: string;
  category: ToolCategory;
  description: string;
  /** When true, the runtime intercepts this functionCall before execution and pauses for human confirmation. */
  requiresApproval?: boolean;
  inputSchema: {
    type: "object";
    properties: Record<
      string,
      {
        type: string;
        description: string;
        enum?: string[];
        items?: { type: string };
      }
    >;
    required?: string[];
  };
  execute(args: Record<string, unknown>): Promise<unknown>;
}

export interface ToolRegistryPort {
  getToolsForInvestor(investorIdOrSlug: string): ScopedTool[];
}

export interface AgentTurnMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AgentRunInput {
  investorId: string;
  investorName: string;
  systemPrompt: string;
  prompt: string;
  history: AgentTurnMessage[];
  tools: ScopedTool[];
  /** Official Gemini HITL resume payload: restores paused contents and appends matching functionResponse. */
  resumeApproval?: {
    checkpoint: HitlResumeCheckpoint;
    responsePayload: Record<string, unknown>;
  };
  signal?: AbortSignal;
}

export type AgentRuntimeEvent =
  | {
      type: "thinking";
      round: number;
      summary: string;
      detail?: string;
      isFinal?: boolean;
    }
  | {
      type: "tool_start";
      callId: string;
      toolName: string;
      category: ToolCategory;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      callId?: string;
      toolName: string;
      category: ToolCategory;
      args: Record<string, unknown>;
      result: unknown;
      durationMs: number;
    }
  | {
      type: "approval_required";
      callId: string;
      toolName: string;
      category: ToolCategory;
      args: Record<string, unknown>;
      checkpoint: HitlResumeCheckpoint;
    }
  | { type: "text_delta"; text: string }
  | { type: "completed"; fullText: string };

export interface AgentRuntimePort {
  readonly providerName: string;
  streamTurn(input: AgentRunInput): AsyncIterable<AgentRuntimeEvent>;
}

export interface CriticReviewPort {
  review(params: {
    userPrompt: string;
    draftAnswer: string;
    profile: InvestorProfile;
    verifiedFacts: Array<{ claim: string; source: string }>;
    unverifiedClaims: string[];
    dataWarnings: string[];
    signal?: AbortSignal;
  }): Promise<CriticReview | null>;
}

export interface ThreadLockPort {
  acquire(params: {
    threadId: string;
    runId: string;
    role: AdvisorRole;
  }): { acquired: true; lock: ThreadLock } | { acquired: false; holder: ThreadLock };
  release(threadId: string, lockToken: string): boolean;
  getLock(threadId: string): ThreadLock | null;
  publish(runId: string, event: Omit<StreamEvent, "id" | "seq" | "timestamp">): StreamEvent;
  subscribe(runId: string, listener: (event: StreamEvent) => void): () => void;
  getEvents(runId: string): StreamEvent[];
}
