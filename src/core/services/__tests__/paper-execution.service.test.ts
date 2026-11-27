import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import { PaperExecutionService } from "../paper-execution.service";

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
});
