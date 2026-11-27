import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { ThreadLockManager } from "@/infrastructure/locks/thread-lock.manager";
import { SuitabilityService } from "@/core/services/suitability.service";
import { FsInvestorRepository } from "../fs-investor.repository";
import { FsMemoryStore } from "../fs-memory.store";
import { JsonlConversationStore } from "../jsonl-conversation.store";

describe("Persistence, Isolation & Stream-Bound Hardening", () => {
  it("persists approvals (with rollback snapshots), audit entries, playbooks, and thread deletions across restarts", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-persist-"));
    const investorsRoot = path.join(tmpRoot, "investors");
    const dataDir = path.join(tmpRoot, "data");
    fs.mkdirSync(investorsRoot, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });

    try {
      const memory = new FsMemoryStore(investorsRoot, dataDir);
      const repo = new FsInvestorRepository(
        investorsRoot,
        dataDir,
        memory,
        new SuitabilityService()
      );
      const created = repo.createInvestor({
        displayName: "Aarav Shah",
        mandate: "Capital Preservation",
        jurisdiction: "US",
        baseCurrency: "USD",
        riskProfile: "Conservative",
        horizon: "5+ years",
        monthlyNetIncome: 12000,
        essentialLiving: 4000,
        debtAndMortgage: 0,
        householdAndEducation: 500,
        recurringSubscriptions: 200,
        plannedGoalSavings: 1500,
        liquidCash: 90000,
        holdings: [
          { symbol: "SGOV", name: "Short Treasury ETF", assetClass: "Fixed Income", marketValue: 110000 },
        ],
        liabilities: [],
        constraints: {
          minEmergencyRunwayMonths: 12,
          maxSingleStockPct: 5,
          maxCommoditiesPct: 15,
          maxCryptoPct: 0,
          exclusions: ["crypto"],
        },
        nextReviewTrigger: "GLD drops > 6%",
      });

      const store1 = new JsonlConversationStore(repo, dataDir);
      const keepThread = store1.createThread(created.investorId, "Persisted Thread");
      const deadThread = store1.createThread(created.investorId, "Deleted Thread");

      store1.upsertApproval({
        id: "apr_persist_1",
        runId: "run_1",
        threadId: keepThread.id,
        investorId: created.investorId,
        actionTitle: "Buy $10,000 GLD",
        targetSummary: "GLD",
        sizingOrScope: "$10,000",
        implications: "Fits cap.",
        state: "approved",
        requestedAt: "2026-11-27T10:00:00Z",
        decidedAt: "2026-11-27T10:01:00Z",
        decidedByRole: "ADMIN",
        executionSummary: "Paper-executed BUY $10,000 GLD",
        beforeProfileSnapshot: created,
      });

      store1.appendAudit({
        id: "aud_persist_1",
        actorRole: "ADMIN",
        investorId: created.investorId,
        investorName: created.displayName,
        action: "approval.approved",
        category: "approval",
        metadata: { approvalId: "apr_persist_1" },
        createdAt: "2026-11-27T10:01:00Z",
      });

      store1.addPlaybook({
        id: "pb_custom_1",
        title: "Custom Tax Harvest Check",
        category: "Portfolio & Risk",
        description: "Check tax-loss opportunities",
        template: "Review tax lots for {{INVESTOR_NAME}}",
        updatedAt: "2026-11-27T10:02:00Z",
      });

      expect(store1.deleteThread(deadThread.id)).toBe(true);

      // Simulate full server restart with fresh store instance reading only from disk
      const store2 = new JsonlConversationStore(repo, dataDir);
      expect(store2.getThread(keepThread.id)).not.toBeNull();
      expect(store2.getThread(deadThread.id)).toBeNull();
      const hydratedApr = store2.getApproval("apr_persist_1");
      expect(hydratedApr?.executionSummary).toBe("Paper-executed BUY $10,000 GLD");
      expect(hydratedApr?.beforeProfileSnapshot?.portfolio.liquidCash).toBe(90000);
      expect(store2.listAudit(10).some((a) => a.id === "aud_persist_1")).toBe(true);
      expect(store2.listPlaybooks().some((p) => p.id === "pb_custom_1")).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("enforces strict per-investor directory isolation in FsMemoryStore.readWorkspaceFile", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-iso-"));
    const investorsRoot = path.join(tmpRoot, "investors");
    const dataDir = path.join(tmpRoot, "data");
    fs.mkdirSync(path.join(investorsRoot, "alice"), { recursive: true });
    fs.mkdirSync(path.join(investorsRoot, "bob"), { recursive: true });
    fs.writeFileSync(path.join(investorsRoot, "alice", "skills.md"), "ALICE SECRET", "utf8");
    fs.writeFileSync(path.join(investorsRoot, "bob", "skills.md"), "BOB SECRET", "utf8");

    try {
      const memory = new FsMemoryStore(investorsRoot, dataDir);
      expect(memory.readWorkspaceFile("alice", "skills.md").content).toBe("ALICE SECRET");
      expect(() => memory.readWorkspaceFile("alice", "../bob/skills.md")).toThrow();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("caps retained event logs in ThreadLockManager to prevent unbounded memory growth", () => {
    const locks = new ThreadLockManager();
    for (let i = 0; i < 75; i++) {
      locks.publish(`run_${i}`, {
        runId: `run_${i}`,
        threadId: "th_1",
        investorId: "inv_1",
        type: "run.completed",
        payload: {},
      });
    }
    // Oldest runs evicted; latest runs retained
    expect(locks.getEvents("run_0")).toHaveLength(0);
    expect(locks.getEvents("run_74")).toHaveLength(1);
  });
});
