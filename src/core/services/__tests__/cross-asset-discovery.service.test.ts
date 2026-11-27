import { describe, expect, it } from "vitest";
import type { EconomicLink } from "@/core/domain/cross-asset";
import type { MarketMoveWindow } from "@/core/domain/market";
import { CrossAssetDiscoveryService } from "../cross-asset-discovery.service";

function makeWindow(symbol: string, dailyReturnsPct: number[]): MarketMoveWindow {
  const bars: MarketMoveWindow["bars"] = [];
  let price = 100;
  for (let i = 0; i < dailyReturnsPct.length; i++) {
    const date = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
    if (i > 0) price *= 1 + dailyReturnsPct[i] / 100;
    bars.push({
      date,
      open: price,
      high: price * 1.01,
      low: price * 0.99,
      close: Number(price.toFixed(4)),
      volume: 1_000_000,
    });
  }
  const first = bars[0];
  const last = bars[bars.length - 1];
  return {
    requestedSymbol: symbol,
    resolvedSymbol: symbol,
    provider: "synthetic",
    currency: "USD",
    lookbackDays: bars.length,
    windowStart: first.date,
    windowEnd: last.date,
    startClose: first.close,
    endClose: last.close,
    returnPct: Number((((last.close - first.close) / first.close) * 100).toFixed(2)),
    peakHigh: Math.max(...bars.map((b) => b.high)),
    peakDate: first.date,
    troughLow: Math.min(...bars.map((b) => b.low)),
    troughDate: last.date,
    peakToTroughPct: -5,
    latestVolume: 1_000_000,
    averageVolume: 1_000_000,
    volumeZScore: 0,
    bars,
  };
}

describe("CrossAssetDiscoveryService (Layer 2 Lead/Lag & Indirect Link Discovery)", () => {
  it("detects a 1-day leading indirect driver (USD/JPY carry unwind) and passes FDR significance", () => {
    const n = 40;
    // USDJPY moves first on day t-1; BTC reacts strongly on day t
    const jpyRets = Array.from({ length: n }, (_, i) =>
      i === 0 ? 0 : Math.sin(i * 0.6) * 1.2 + Math.cos(i * 0.3) * 0.6
    );
    const btcRets = Array.from({ length: n }, (_, i) =>
      i <= 1 ? 0 : jpyRets[i - 1] * 2.2 + Math.sin(i * 1.7) * 0.15
    );
    const noiseRets = Array.from({ length: n }, (_, i) =>
      i === 0 ? 0 : Math.sin(i * 3.1) * 0.9
    );

    const target = makeWindow("BTC", btcRets);
    const jpyLink: EconomicLink = {
      symbol: "USDJPY",
      label: "USD/JPY Carry Proxy",
      category: "forex",
      relationType: "indirect_second_order",
      expectedSign: "positive",
      mechanism: "Yen carry-trade unwind triggers crypto deleveraging",
    };
    const oilLink: EconomicLink = {
      symbol: "CL=F",
      label: "WTI Crude Oil",
      category: "gold_commodity",
      relationType: "indirect_second_order",
      expectedSign: "regime_dependent",
      mechanism: "Energy inflation channel",
    };

    const report = new CrossAssetDiscoveryService().discover({
      target,
      candidates: [
        { link: jpyLink, window: makeWindow("USDJPY", jpyRets) },
        { link: oilLink, window: makeWindow("CL=F", noiseRets) },
      ],
      evaluationDays: 8,
    });

    expect(report.targetCategory).toBe("crypto");
    const jpySignal = report.indirectDrivers.find((d) => d.symbol === "USDJPY")!;
    expect(jpySignal.driverLeadsBy1DayCorr).toBeGreaterThan(0.85);
    expect(jpySignal.statisticallySignificant).toBe(true);
    expect(jpySignal.leadLagNote).toContain("led BTC by 1 trading day");
    expect(report.discoveredStatisticalLinks.some((d) => d.symbol === "USDJPY")).toBe(true);
  });
});
