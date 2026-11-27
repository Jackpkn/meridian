import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { AgentRunInput, AgentRuntimeEvent, AgentRuntimePort } from "@/core/ports/agent";
import { HistoryCompactorService } from "../history-compactor.service";
import { PromptCompilerService } from "../prompt-compiler.service";
import { SuitabilityService } from "../suitability.service";
import { WealthOrchestratorService } from "../wealth-orchestrator.service";
import { ThreadLockManager } from "@/infrastructure/locks/thread-lock.manager";
import { FsInvestorRepository } from "@/infrastructure/repositories/fs-investor.repository";
import { FsMemoryStore } from "@/infrastructure/repositories/fs-memory.store";
import { JsonlConversationStore } from "@/infrastructure/repositories/jsonl-conversation.store";
import { InvestorToolRegistry } from "@/infrastructure/tools/tool-registry";

/** Minimal test double invoking the model-callable `stage_portfolio_action` tool directly (no regexes). */
class MockAgentRuntime implements AgentRuntimePort {
  readonly providerName = "MockTestRuntime";

  async *streamTurn(input: AgentRunInput): AsyncIterable<AgentRuntimeEvent> {
    const stageTool = input.tools.find((t) => t.name === "stage_portfolio_action");
    if (stageTool) {
      const args = {
        action_title: "Buy $15,000 IAU",
        target_summary: `${input.investorName} — Commodities Sleeve`,
        sizing_or_scope: "$15,000 IAU",
        implications: "Within commodities cap and emergency runway.",
      };
      const result = await stageTool.execute(args);
      yield {
        type: "tool_result",
        toolName: stageTool.name,
        category: stageTool.category,
        args,
        result,
        durationMs: 2,
      };
    }
    const text = "Staged preview for explicit approval.";
    yield { type: "text_delta", text };
    yield { type: "completed", fullText: text };
  }
}

describe("WealthOrchestratorService (SOLID End-to-End Flow)", () => {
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
  const orchestrator = new WealthOrchestratorService({
    investors,
    memory,
    conversations,
    tools,
    runtime: new MockAgentRuntime(),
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

  it("stages approvals via model-invoked stage_portfolio_action tool and resolves explicitly", async () => {
    const thread = conversations.listThreads("inv_elena_vance")[0];
    const { runId } = await orchestrator.submitPrompt({
      investorId: "inv_elena_vance",
      threadId: thread.id,
      text: "Please stage a $15,000 IAU purchase",
      role: "ADVISOR",
    });

    expect(runId).toMatch(/^run_/);
    await new Promise((r) => setTimeout(r, 40));

    const updatedThread = conversations.getThread(thread.id);
    expect(updatedThread?.status).toBe("waiting_approval");

    const approvals = conversations.listApprovals(thread.id);
    expect(approvals).toHaveLength(1);
    expect(approvals[0].state).toBe("pending");
    expect(approvals[0].actionTitle).toBe("Buy $15,000 IAU");

    const resolved = orchestrator.resolveApproval({
      approvalId: approvals[0].id,
      decision: "approved",
      role: "ADMIN",
      note: "Verified within commodities cap",
    });
    expect(resolved.state).toBe("approved");
  });
});
