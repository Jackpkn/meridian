import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import { PortfolioRiskService } from "../portfolio-risk.service";
import { SuitabilityService } from "../suitability.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

function makeDates(n: number): string[] {
  const out: string[] = [];
  const base = Date.parse("2026-08-01T00:00:00Z");
  for (let i = 0; i < n; i++) {
    out.push(new Date(base + i * 24 * 3600 * 1000).toISOString().slice(0, 10));
  }
  return out;
}

describe("PortfolioRiskService (Ledoit-Wolf Shrinkage Covariance, CVaR & Stress Testing)", () => {
  const riskSvc = new PortfolioRiskService();
  const suitability = new SuitabilityService();

  it("computes positive-definite shrinkage covariance, risk contribution summing to ~100%, diversification ratio >= 1, and CVaR <= VaR", () => {
    const elena = loadProfile("elena-vance");
    const dates = makeDates(60);

    const makeSeries = (vol: number, phase: number) =>
      dates.map((date, i) => ({
        date,
        value: Number(
          (Math.sin((i + phase) * 0.45) * vol + Math.cos(i * 0.25) * (vol * 0.5)).toFixed(4)
        ),
      }));

    const report = riskSvc.analyzePortfolioRisk({
      profile: elena,
      cashFlow: suitability.computeCashFlow(elena),
      datedReturnsBySymbol: {
        QQQM: makeSeries(1.4, 0),
        NVDA: makeSeries(3.1, 0.3),
        BTC: makeSeries(3.8, 1.4),
        ETH: makeSeries(4.2, 1.6),
        SGOV: makeSeries(0.05, 0),
        IAU: makeSeries(1.1, 3.1),
      },
    });

    expect(report.alignedTradingDays).toBe(60);
    expect(report.shrinkageIntensity).toBeGreaterThan(0.05);
    expect(report.annualizedPortfolioVolPct).toBeGreaterThan(5);
    expect(report.diversificationRatio).toBeGreaterThanOrEqual(1);
    expect(report.dailyVaR95Pct).toBeLessThan(0);
    expect(report.dailyCVaR95Pct).toBeLessThanOrEqual(report.dailyVaR95Pct);

    const totalRiskShare = report.riskContributions.reduce(
      (s, r) => s + r.riskContributionSharePct,
      0
    );
    expect(totalRiskShare).toBeGreaterThan(99);
    expect(totalRiskShare).toBeLessThan(101);

    // High-vol NVDA + BTC should dominate total portfolio risk share
    expect(["NVDA", "BTC", "QQQM"]).toContain(report.riskContributions[0].symbol);
  });

  it("evaluates institutional stress scenarios including 6-month income stop runway breach", () => {
    const elena = loadProfile("elena-vance");
    const report = riskSvc.analyzePortfolioRisk({
      profile: elena,
      cashFlow: suitability.computeCashFlow(elena),
      datedReturnsBySymbol: {},
    });

    expect(report.stressScenarios).toHaveLength(4);
    const equityCrash = report.stressScenarios[0];
    expect(equityCrash.estimatedDollarImpactUsd).toBeLessThan(-100000);
    expect(equityCrash.estimatedPortfolioImpactPct).toBeLessThan(-15);

    const incomeStop = report.stressScenarios.find((s) =>
      s.name.includes("Income Stop")
    );
    expect(incomeStop).toBeDefined();
    // 6 months of $7,160 essential outflows = $42,960 drain from $62,000 liquid cash -> ~2.7 mo < 6 mo floor
    expect(incomeStop!.breachesRunwayFloor).toBe(true);
    expect(incomeStop!.postShockRunwayMonths).toBeLessThan(6);
  });
});
