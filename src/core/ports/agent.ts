import type { AdvisorRole, StreamEvent, ThreadLock, ToolCategory } from "../domain/conversation";
import type { InvestorProfile } from "../domain/investor";
import type { CriticReview } from "../domain/verification";

export interface ScopedTool {
  name: string;
  category: ToolCategory;
  description: string;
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
