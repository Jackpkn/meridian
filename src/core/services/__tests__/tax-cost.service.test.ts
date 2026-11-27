import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import { DecisionScoringService } from "../decision-scoring.service";
import { TaxCostService } from "../tax-cost.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

describe("TaxCostService (Layer 9 Tax, Cost-Basis, Wash-Sale & Fee Engine)", () => {
  const taxSvc = new TaxCostService();
  const scoring = new DecisionScoringService();

  it("computes long-term capital gains tax drag for Elena Vance trimming NVDA held > 365 days", () => {
    const elena = loadProfile("elena-vance");
    // Elena's NVDA acquiredAt = 2025-03-10, asOf = 2026-11-27 (>365d -> LTCG 15%)
    // Market value $215,000, cost basis $124,000 -> selling $50,000 has proportional gain ~$21,162.79
    const impact = taxSvc.evaluateTradeCosts({
      profile: elena,
      symbol: "NVDA",
      action: "sell",
      amountUsd: 50000,
    });

    expect(impact.holdingPeriodStatus).toBe("long_term");
    expect(impact.applicableTaxRatePct).toBe(15);
    expect(impact.realizedGainUsd).toBeGreaterThan(20000);
    expect(impact.estimatedTaxDragUsd).toBeCloseTo(impact.realizedGainUsd * 0.15, 1);
    expect(impact.estimatedSlippageBps).toBe(6);
    expect(impact.washSaleWarning).toBeNull();
  });

  it("applies short-term capital gains rate when holding period is under 365 days", () => {
    const elena = loadProfile("elena-vance");
    const nvda = elena.portfolio.holdings.find((h) => h.symbol === "NVDA")!;
    nvda.acquiredAt = "2026-08-01"; // < 365 days before 2026-11-27

    const impact = taxSvc.evaluateTradeCosts({
      profile: elena,
      symbol: "NVDA",
      action: "sell",
      amountUsd: 50000,
    });

    expect(impact.holdingPeriodStatus).toBe("short_term");
    expect(impact.applicableTaxRatePct).toBe(35);
    expect(impact.estimatedTaxDragUsd).toBeGreaterThan(7000);
  });

  it("detects a 30-day IRS wash-sale collision when re-buying a recently sold loss position", () => {
    const david = loadProfile("david-chen");
    david.taxProfile = {
      filingJurisdiction: "US",
      shortTermCapGainsPct: 35,
      longTermCapGainsPct: 20,
      recentLossSales: [
        { symbol: "GLD", soldAt: "2026-11-15", lossUsd: 8400 },
      ],
    };

    const card = scoring.evaluate({
      profile: david,
      symbol: "GLD",
      action: "buy",
      proposedAmountUsd: 25000,
      factorScores: {
        fundamentals: 78,
        valuation: 72,
        quality: 80,
        momentum: 68,
        portfolio_fit: 76,
      },
    });

    expect(card.taxAndCostImpact?.washSaleWarning).toMatch(/30-day wash-sale/i);
    expect(card.suitabilityFlags.some((f) => /wash-sale/i.test(f))).toBe(true);
    const gate5 = card.gates.find((g) => g.gateId === "opportunity_timing");
    expect(gate5?.status).toBe("caution");
  });
});
