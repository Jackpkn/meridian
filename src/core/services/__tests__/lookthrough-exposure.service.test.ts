import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import { LookThroughExposureService } from "../lookthrough-exposure.service";
import { SuitabilityService } from "../suitability.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

describe("LookThroughExposureService (ETF Look-Through & Risk Capacity)", () => {
  const suitability = new SuitabilityService();
  const lookThrough = new LookThroughExposureService();

  it("detects Elena Vance's hidden NVDA cap breach across direct shares + QQQM ETF look-through", () => {
    const elena = loadProfile("elena-vance");
    const report = lookThrough.analyze(elena, suitability.computeCashFlow(elena));

    const nvda = report.issuerExposures.find((e) => e.symbol === "NVDA");
    expect(nvda).toBeDefined();
    expect(nvda!.directUsd).toBe(215000);
    expect(nvda!.indirectViaEtfsUsd).toBeGreaterThan(20000);
    expect(nvda!.totalWeightPct).toBeGreaterThan(27);
    expect(nvda!.breachesSingleStockCap).toBe(true);
    expect(
      report.hiddenConcentrationAlerts.some((a) => a.startsWith("HIDDEN_CAP_BREACH:"))
    ).toBe(true);
    expect(report.riskCapacity.statedRiskTolerance).toBe("Growth / Tactical");
    expect(report.riskCapacity.financialRiskCapacity).toBe("Moderate");
  });

  it("confirms David Chen has zero single-stock look-through breaches and high defensive liquidity", () => {
    const david = loadProfile("david-chen");
    const report = lookThrough.analyze(david, suitability.computeCashFlow(david));

    expect(report.issuerExposures.some((e) => e.breachesSingleStockCap)).toBe(false);
    expect(report.liquidityTiers.highVolDigitalPct).toBe(0);
    // David's stated tolerance is Conservative, yet his objective financial risk capacity is High (0 debt, 27mo runway)
    expect(report.riskCapacity.statedRiskTolerance).toBe("Conservative");
    expect(report.riskCapacity.financialRiskCapacity).toBe("High");
    expect(report.riskCapacity.runwaySurplusMonths).toBeGreaterThan(5);
  });

  it("supports dynamic custom ETF constituent overrides without hardcoding", () => {
    const elena = loadProfile("elena-vance");
    const report = lookThrough.analyze(elena, suitability.computeCashFlow(elena), {
      QQQM: [
        { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 15.0 },
        { symbol: "QQQM_OTHER", name: "Other", sector: "Technology & AI", weightPct: 85.0 },
      ],
    });

    const nvda = report.issuerExposures.find((e) => e.symbol === "NVDA");
    // 215,000 + 15% of 240,000 (36,000) = 251,000 (~29.19%)
    expect(nvda!.totalUsd).toBe(251000);
    expect(nvda!.totalWeightPct).toBeCloseTo(29.19, 1);
  });
});
