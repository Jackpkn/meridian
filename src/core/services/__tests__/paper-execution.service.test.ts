import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import { ThreadLockManager } from "@/infrastructure/locks/thread-lock.manager";
import { FsInvestorRepository } from "@/infrastructure/repositories/fs-investor.repository";
import { FsMemoryStore } from "@/infrastructure/repositories/fs-memory.store";
import { JsonlConversationStore } from "@/infrastructure/repositories/jsonl-conversation.store";
import { ApprovalGateService } from "../approval-gate.service";
import { PaperExecutionService } from "../paper-execution.service";
import { SuitabilityService } from "../suitability.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

describe("PaperExecutionService (Deterministic Post-Approval Paper Ledger)", () => {
  const svc = new PaperExecutionService();

  it("rebalances $25,000 from CASH to SGOV for David Chen and recalculates cash and weights", () => {
    const david = loadProfile("david-chen");
    const res = svc.applyExecution(david, {
      kind: "rebalance",
      fromSymbol: "CASH",
      toSymbol: "SGOV",
      amountUsd: 25000,
    });

    expect(res.executed).toBe(true);
    expect(res.updatedProfile.portfolio.liquidCash).toBe(235000);
    expect(res.updatedProfile.portfolio.totalValue).toBe(3450000);
    const sgov = res.updatedProfile.portfolio.holdings.find((h) => h.symbol === "SGOV");
    const cash = res.updatedProfile.portfolio.holdings.find((h) => h.symbol === "CASH");
    expect(sgov?.marketValue).toBe(1005000);
    expect(cash?.marketValue).toBe(235000);
    expect(res.summary).toContain("CASH → SGOV");
  });

  it("records a 30-day wash-sale loss entry when selling a position below cost basis", () => {
    const elena = loadProfile("elena-vance");
    const nvda = elena.portfolio.holdings.find((h) => h.symbol === "NVDA")!;
    nvda.costBasisUsd = 260000; // Underwater lot
    nvda.shares = 1600;

    const res = svc.applyExecution(elena, {
      kind: "sell",
      symbol: "NVDA",
      amountUsd: 43000, // 20% of $215,000 -> sold basis = $52,000 -> $9,000 realized loss
    });

    expect(res.executed).toBe(true);
    const afterNvda = res.updatedProfile.portfolio.holdings.find((h) => h.symbol === "NVDA")!;
    expect(afterNvda.marketValue).toBe(172000);
    expect(afterNvda.costBasisUsd).toBeCloseTo(208000, 1);
    expect(afterNvda.shares).toBeCloseTo(1280, 1);
    expect(res.updatedProfile.portfolio.liquidCash).toBe(105000);
    expect(res.updatedProfile.taxProfile?.recentLossSales.length).toBe(1);
    expect(res.updatedProfile.taxProfile?.recentLossSales[0].lossUsd).toBeCloseTo(9000, 1);
  });

  it("blocks a paper buy that exceeds available liquid cash", () => {
    const elena = loadProfile("elena-vance");
    const res = svc.applyExecution(elena, {
      kind: "buy",
      symbol: "IAU",
      amountUsd: 100000, // exceeds $62,000 liquid cash
    });

    expect(res.executed).toBe(false);
    expect(res.updatedProfile.portfolio.liquidCash).toBe(62000);
    expect(res.warnings[0]).toMatch(/Insufficient CASH/i);
  });

  it("updates nextReviewTrigger cleanly on approval", () => {
    const david = loadProfile("david-chen");
    const res = svc.applyExecution(david, {
      kind: "update_trigger",
      newReviewTrigger: "10Y US Real Yield moves > 25 bps or GLD drops > 8%",
    });

    expect(res.executed).toBe(true);
    expect(res.updatedProfile.nextReviewTrigger).toBe(
      "10Y US Real Yield moves > 25 bps or GLD drops > 8%"
    );
  });

  it("supports end-to-end investor onboarding, paper-trade approval execution, 1-click rollback, and clean profile deletion", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-ledger-test-"));
    const investorsRoot = path.join(tmpRoot, "investors");
    const dataDir = path.join(tmpRoot, "data");
    fs.mkdirSync(investorsRoot, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });

    try {
      const memory = new FsMemoryStore(investorsRoot, dataDir);
      const suitability = new SuitabilityService();
      const repo = new FsInvestorRepository(investorsRoot, dataDir, memory, suitability);
      const conversations = new JsonlConversationStore(repo, dataDir);
      const locks = new ThreadLockManager();
      const gate = new ApprovalGateService({ investors: repo, memory, conversations, locks });

      // 1. Create isolated investor profile
      const created = repo.createInvestor({
        displayName: "Priya Nair",
        mandate: "Balanced Core ETF & Treasury Income",
        jurisdiction: "US",
        baseCurrency: "USD",
        riskProfile: "Balanced",
        horizon: "Long-Term (5-10 years)",
        monthlyNetIncome: 16000,
        essentialLiving: 5000,
        debtAndMortgage: 1000,
        householdAndEducation: 500,
        recurringSubscriptions: 200,
        plannedGoalSavings: 2000,
        liquidCash: 80000,
        holdings: [
          { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US Equity", marketValue: 120000 },
        ],
        liabilities: [],
        constraints: {
          minEmergencyRunwayMonths: 6,
          maxSingleStockPct: 15,
          maxCommoditiesPct: 15,
          maxCryptoPct: 5,
          exclusions: ["leverage"],
        },
        nextReviewTrigger: "VOO drops > 10%",
      });

      expect(created.portfolio.totalValue).toBe(200000);
      expect(created.portfolio.liquidCash).toBe(80000);

      // 2. Stage & approve a $20,000 BUY SGOV trade -> mutates paper ledger
      const thread = conversations.createThread(created.investorId, "Test Desk");
      const staged = gate.stageApproval({
        runId: "run_1",
        threadId: thread.id,
        profile: created,
        actionTitle: "Buy $20,000 SGOV",
        targetSummary: "SGOV",
        sizingOrScope: "$20,000 from CASH",
        implications: "Maintains > 8 mo runway.",
        executionSpec: {
          kind: "buy",
          symbol: "SGOV",
          amountUsd: 20000,
        },
      });

      const resolved = gate.resolveApproval({
        approvalId: staged.id,
        decision: "approved",
        role: "ADMIN",
      });
      expect(resolved.approval.beforeProfileSnapshot?.portfolio.liquidCash).toBe(80000);
      expect(repo.findByIdOrSlug(created.investorId)?.portfolio.liquidCash).toBe(60000);

      // 3. 1-click rollback restores exact pre-trade cash & holdings
      const rolled = gate.rollbackPaperExecution({
        approvalId: staged.id,
        role: "ADMIN",
      });
      expect(rolled.rolledBackAt).toBeTruthy();
      expect(repo.findByIdOrSlug(created.investorId)?.portfolio.liquidCash).toBe(80000);
      expect(
        repo.findByIdOrSlug(created.investorId)?.portfolio.holdings.some((h) => h.symbol === "SGOV")
      ).toBe(false);

      // 4. Delete investor removes directory cleanly
      expect(repo.deleteInvestor(created.investorId)).toBe(true);
      expect(repo.findByIdOrSlug(created.investorId)).toBeNull();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
