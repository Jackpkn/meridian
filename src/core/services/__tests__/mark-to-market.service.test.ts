import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import type { MarketMoveWindow } from "@/core/domain/market";
import { MarkToMarketService } from "../mark-to-market.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

function mockWindow(symbol: string, endClose: number, returnPct: number): MarketMoveWindow {
  return {
    requestedSymbol: symbol,
    resolvedSymbol: symbol,
    provider: "yahoo",
    currency: "USD",
    lookbackDays: 30,
    windowStart: "2026-10-27",
    windowEnd: "2026-11-27",
    startClose: endClose / (1 + returnPct / 100),
    endClose,
    returnPct,
    peakHigh: endClose * 1.05,
    peakDate: "2026-11-01",
    troughLow: endClose * 0.95,
    troughDate: "2026-11-20",
    peakToTroughPct: -9.5,
    latestVolume: 1000,
    averageVolume: 1000,
    volumeZScore: 0,
    bars: [],
  };
}

describe("MarkToMarketService (Real-Time Shares × Live Quote Valuation)", () => {
  const svc = new MarkToMarketService();

  it("revalues holdings from shares × livePrice, computes unrealized P&L vs cost basis, and updates live weights", () => {
    const elena = loadProfile("elena-vance");
    // Elena has 1580 NVDA shares (costBasis $124,000) and 1.24 BTC (costBasis $82,000)
    const report = svc.compute({
      profile: elena,
      liveWindows: {
        NVDA: mockWindow("NVDA", 150, 10.2), // 1580 * 150 = $237,000 (+$113,000 P&L)
        BTC: mockWindow("BTC", 100000, 5.0), // 1.24 * 100,000 = $124,000 (+$42,000 P&L)
      },
    });

    expect(report.liveQuotedCount).toBe(2);
    const nvda = report.holdings.find((h) => h.symbol === "NVDA")!;
    expect(nvda.valuationMethod).toBe("shares_x_live_price");
    expect(nvda.liveValueUsd).toBe(237000);
    expect(nvda.unrealizedPnlUsd).toBe(113000);
    expect(nvda.liveWeightPct).toBeGreaterThan(nvda.snapshotWeightPct);

    const cash = report.holdings.find((h) => h.symbol === "CASH")!;
    expect(cash.valuationMethod).toBe("cash_par");
    expect(cash.liveValueUsd).toBe(62000);

    // Live profile mirrors revalued totals
    expect(report.liveProfile.portfolio.totalValue).toBe(report.liveTotalUsd);
    expect(report.liveTotalUsd).toBeGreaterThan(report.snapshotTotalUsd);
  });
});
