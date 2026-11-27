import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import type { MarketMoveWindow } from "@/core/domain/market";
import { OpportunityMonitorService } from "../opportunity-monitor.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

describe("OpportunityMonitorService (Threshold-Only Proactive Alerts)", () => {
  const monitor = new OpportunityMonitorService();

  it("surfaces hidden ETF look-through breach for Elena Vance and excess cash opportunity for David Chen without noise", () => {
    const elenaAlerts = monitor.scanInvestor({
      profile: loadProfile("elena-vance"),
    });
    expect(
      elenaAlerts.some(
        (a) => a.category === "concentration" && a.symbol === "NVDA" && a.severity === "high"
      )
    ).toBe(true);

    const davidAlerts = monitor.scanInvestor({
      profile: loadProfile("david-chen"),
    });
    expect(
      davidAlerts.some(
        (a) => a.category === "cash_opportunity" && a.severity === "info"
      )
    ).toBe(true);
    // David's runway is 27 mo (> 18 mo) — zero liquidity warning spam
    expect(davidAlerts.some((a) => a.category === "liquidity")).toBe(false);
  });

  it("triggers a high-severity alert when live GLD drop exceeds David Chen's 6% review trigger and stays quiet on minor 1.2% moves", () => {
    const david = loadProfile("david-chen");

    const quietWindow: MarketMoveWindow = {
      requestedSymbol: "GLD",
      resolvedSymbol: "GLD",
      provider: "test",
      currency: "USD",
      lookbackDays: 30,
      windowStart: "2026-10-27",
      windowEnd: "2026-11-27",
      startClose: 250,
      endClose: 247,
      returnPct: -1.2,
      peakHigh: 252,
      peakDate: "2026-11-01",
      troughLow: 246,
      troughDate: "2026-11-26",
      peakToTroughPct: -2.4,
      latestVolume: 1000,
      averageVolume: 1000,
      volumeZScore: 0,
      bars: [],
    };
    const quietAlerts = monitor.scanInvestor({
      profile: david,
      liveWindows: { GLD: quietWindow },
    });
    expect(quietAlerts.some((a) => a.category === "trigger_breach")).toBe(false);

    const breachAlerts = monitor.scanInvestor({
      profile: david,
      liveWindows: {
        GLD: { ...quietWindow, returnPct: -10.98, peakToTroughPct: -17.42 },
      },
    });
    expect(
      breachAlerts.some(
        (a) => a.category === "trigger_breach" && a.symbol === "GLD" && a.severity === "high"
      )
    ).toBe(true);
  });

  it("ignores weight-cap percentages in nextReviewTrigger so Elena Vance's live -14.06% NVDA drawdown triggers an alert", () => {
    const elena = loadProfile("elena-vance");
    const nvdaWindow: MarketMoveWindow = {
      requestedSymbol: "NVDA",
      resolvedSymbol: "NVDA",
      provider: "yahoo",
      currency: "USD",
      lookbackDays: 30,
      windowStart: "2026-10-26",
      windowEnd: "2026-11-25",
      startClose: 148,
      endClose: 127.19,
      returnPct: -14.06,
      peakHigh: 152,
      peakDate: "2026-10-28",
      troughLow: 120,
      troughDate: "2026-11-20",
      peakToTroughPct: -21.05,
      latestVolume: 1000,
      averageVolume: 1000,
      volumeZScore: 0,
      bars: [],
    };

    // Mild -4% single-stock dip stays quiet
    const quietAlerts = monitor.scanInvestor({
      profile: elena,
      liveWindows: { NVDA: { ...nvdaWindow, returnPct: -4.0, peakToTroughPct: -6.2 } },
    });
    expect(quietAlerts.some((a) => a.category === "trigger_breach" && a.symbol === "NVDA")).toBe(
      false
    );

    // Live -14.06% NVDA move crosses the 10% single-stock threshold even though nextReviewTrigger says "25% weight"
    const breachAlerts = monitor.scanInvestor({
      profile: elena,
      liveWindows: { NVDA: nvdaWindow },
    });
    expect(
      breachAlerts.some(
        (a) => a.category === "trigger_breach" && a.symbol === "NVDA" && a.severity === "high"
      )
    ).toBe(true);
  });
});
