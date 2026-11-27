import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type {
  AgentRunInput,
  AgentRuntimeEvent,
  AgentRuntimePort,
} from "@/core/ports/agent";
import { HistoryCompactorService } from "../history-compactor.service";
import { PromptCompilerService } from "../prompt-compiler.service";
import { SuitabilityService } from "../suitability.service";
import { WealthOrchestratorService } from "../wealth-orchestrator.service";
import { ThreadLockManager } from "@/infrastructure/locks/thread-lock.manager";
import { FsInvestorRepository } from "@/infrastructure/repositories/fs-investor.repository";
import { FsMemoryStore } from "@/infrastructure/repositories/fs-memory.store";
import { JsonlConversationStore } from "@/infrastructure/repositories/jsonl-conversation.store";
import { InvestorToolRegistry } from "@/infrastructure/tools/tool-registry";

/**
 * Test double implementing Google's official Gemini HITL protocol:
 * 1. First turn intercepts `stage_portfolio_action` (requiresApproval) and yields `approval_required` + checkpoint (pausing with ZERO premature text).
 * 2. Resumed turn receives `input.resumeApproval` (matching call id + approved/rejected functionResponse) and generates a decision-aware continuation.
 */
class HitlMockAgentRuntime implements AgentRuntimePort {
  readonly providerName = "MockHitlGeminiRuntime";
  public lastResumeInput: AgentRunInput["resumeApproval"] | undefined;

  async *streamTurn(input: AgentRunInput): AsyncIterable<AgentRuntimeEvent> {
    if (input.resumeApproval) {
      this.lastResumeInput = input.resumeApproval;
      const status = String(input.resumeApproval.responsePayload.status ?? "");
      const note = String(input.resumeApproval.responsePayload.advisorNote ?? "");
      const text =
        status === "approved_by_human"
          ? `Confirmed approval for ${input.resumeApproval.checkpoint.pendingCall.args.action_title}. Note recorded: ${note}.`
          : `Understood — rejected with zero changes. Adjusting next steps based on note: ${note}.`;
      yield { type: "text_delta", text };
      yield { type: "completed", fullText: text };
      return;
    }

    const stageTool = input.tools.find((t) => t.name === "stage_portfolio_action");
    if (stageTool?.requiresApproval) {
      const args = {
        action_title: "Buy $15,000 IAU",
        target_summary: `${input.investorName} — Commodities Sleeve`,
        sizing_or_scope: "$15,000 IAU",
        implications: "Within commodities cap and emergency runway.",
      };
      yield {
        type: "approval_required",
        callId: "fc_hitl_001",
        toolName: stageTool.name,
        category: stageTool.category,
        args,
        checkpoint: {
          contents: [
            { role: "user", parts: [{ text: input.prompt }] },
            {
              role: "model",
              parts: [
                {
                  thoughtSignature: "sig_mock_123",
                  functionCall: { id: "fc_hitl_001", name: stageTool.name, args },
                },
              ],
            },
          ],
          pendingCall: { id: "fc_hitl_001", name: stageTool.name, args },
          siblingResponseParts: [],
        },
      };
      return;
    }

    const text = "Completed analysis.";
    yield { type: "text_delta", text };
    yield { type: "completed", fullText: text };
  }
}

describe("WealthOrchestratorService (Official Gemini HITL Pause & Resume)", () => {
  const investorsRoot = path.resolve(process.cwd(), "investors");
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-test-"));

  afterAll(() => {
    fs.rmSync(tmpData, { recursive: true, force: true });
  });

  const suitability = new SuitabilityService();
  const memory = new FsMemoryStore(investorsRoot, tmpData);
  const investors = new FsInvestorRepository(investorsRoot, tmpData, memory, suitability);
  const conversations = new JsonlConversationStore(investors, tmpData);
  const locks = new ThreadLockManager();
  const tools = new InvestorToolRegistry(investors, memory, suitability);
  const runtime = new HitlMockAgentRuntime();
  const orchestrator = new WealthOrchestratorService({
    investors,
    memory,
    conversations,
    tools,
    runtime,
    locks,
    promptCompiler: new PromptCompilerService(),
    historyCompactor: new HistoryCompactorService(),
  });

  it("blocks Viewer role from submitting prompts", async () => {
    const thread = conversations.listThreads("inv_david_chen")[0];
    await expect(
      orchestrator.submitPrompt({
        investorId: "inv_david_chen",
        threadId: thread.id,
        text: "Check GLD risk",
        role: "VIEWER",
      })
    ).rejects.toThrow("FORBIDDEN_READ_ONLY");
  });

  it("pauses cleanly without premature text on requiresApproval, then resumes with official functionResponse on Approve", async () => {
    const thread = conversations.createThread("inv_elena_vance", "HITL Approve Test");
    const { runId } = await orchestrator.submitPrompt({
      investorId: "inv_elena_vance",
      threadId: thread.id,
      text: "Please stage a $15,000 IAU purchase",
      role: "ADVISOR",
    });

    expect(runId).toMatch(/^run_/);
    await new Promise((r) => setTimeout(r, 40));

    // Must pause in waiting_approval with ZERO premature assistant text!
    expect(conversations.getThread(thread.id)?.status).toBe("waiting_approval");
    const preMessages = conversations.listMessages(thread.id);
    expect(preMessages.filter((m) => m.role === "assistant")).toHaveLength(0);

    const approvals = conversations.listApprovals(thread.id);
    expect(approvals).toHaveLength(1);
    expect(approvals[0].state).toBe("pending");
    expect(approvals[0].resumeCheckpoint?.pendingCall.id).toBe("fc_hitl_001");

    // Human approves -> resumes run automatically with matching call id + approved_by_human
    const { approval: resolved, resumedRunId } = orchestrator.resolveApproval({
      approvalId: approvals[0].id,
      decision: "approved",
      role: "ADMIN",
      note: "Verified within commodities cap",
    });
    expect(resolved.state).toBe("approved");
    expect(resumedRunId).toMatch(/^run_/);

    await new Promise((r) => setTimeout(r, 50));

    expect(runtime.lastResumeInput?.checkpoint.pendingCall.id).toBe("fc_hitl_001");
    expect(runtime.lastResumeInput?.responsePayload.status).toBe("approved_by_human");
    const postAssistant = conversations
      .listMessages(thread.id)
      .filter((m) => m.role === "assistant");
    expect(postAssistant).toHaveLength(1);
    expect(postAssistant[0].content).toContain("Confirmed approval for Buy $15,000 IAU");
    expect(postAssistant[0].content).toContain("Verified within commodities cap");
  });

  it("resumes cleanly with rejected_by_human and advisor feedback when rejected", async () => {
    const thread = conversations.createThread("inv_david_chen", "HITL Reject Test");
    await orchestrator.submitPrompt({
      investorId: "inv_david_chen",
      threadId: thread.id,
      text: "Stage $15,000 purchase",
      role: "ADVISOR",
    });

    await new Promise((r) => setTimeout(r, 40));
    const approvals = conversations.listApprovals(thread.id);
    expect(approvals).toHaveLength(1);

    const { approval: rejected, resumedRunId } = orchestrator.resolveApproval({
      approvalId: approvals[0].id,
      decision: "rejected",
      role: "ADVISOR",
      note: "Make it $5,000 instead",
    });
    expect(rejected.state).toBe("rejected");
    expect(resumedRunId).toMatch(/^run_/);

    await new Promise((r) => setTimeout(r, 50));

    expect(runtime.lastResumeInput?.responsePayload.status).toBe("rejected_by_human");
    const postAssistant = conversations
      .listMessages(thread.id)
      .filter((m) => m.role === "assistant");
    expect(postAssistant).toHaveLength(1);
    expect(postAssistant[0].content).toContain("rejected with zero changes");
    expect(postAssistant[0].content).toContain("Make it $5,000 instead");
  });
});
