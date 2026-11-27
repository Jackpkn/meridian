import { describe, expect, it } from "vitest";
import type { MacroDriverSnapshot, MarketMoveWindow } from "@/core/domain/market";
import { QuantAttributionService } from "../quant-attribution.service";

function makeDate(offsetDays: number): string {
  const d = new Date(Date.UTC(2026, 7, 1 + offsetDays));
  return d.toISOString().slice(0, 10);
}

function buildSyntheticFixture(finalDayShockPct: number) {
  const n = 50;
  const realYieldPts: Array<{ date: string; value: number }> = [];
  const dxyPts: Array<{ date: string; value: number }> = [];
  const bars: MarketMoveWindow["bars"] = [];

  let ry = 1.8;
  let dxy = 100.0;
  let gold = 250.0;

  for (let i = 0; i < n; i++) {
    const date = makeDate(i);
    const dRy = i === 0 ? 0 : Math.sin(i * 0.7) * 0.1 + (i >= n - 5 ? 0.06 : 0);
    const dDxyPct = i === 0 ? 0 : Math.cos(i * 0.5) * 0.6 + (i >= n - 5 ? 0.35 : 0);

    ry += dRy;
    dxy *= 1 + dDxyPct / 100;

    // Data generating process: Gold% = -6.0 * ΔRealYield - 0.9 * ΔDXY% + optional shock
    const extraShock = i === n - 1 ? finalDayShockPct : 0;
    const goldRetPct = i === 0 ? 0 : -6.0 * dRy - 0.9 * dDxyPct + extraShock;
    gold *= 1 + goldRetPct / 100;

    realYieldPts.push({ date, value: Number(ry.toFixed(4)) });
    dxyPts.push({ date, value: Number(dxy.toFixed(4)) });
    bars.push({
      date,
      open: gold,
      high: gold * 1.005,
      low: gold * 0.995,
      close: Number(gold.toFixed(4)),
      volume: 10_000_000,
    });
  }

  const priceWindow: MarketMoveWindow = {
    requestedSymbol: "GLD",
    resolvedSymbol: "GLD",
    provider: "synthetic-test",
    currency: "USD",
    lookbackDays: n,
    windowStart: bars[0].date,
    windowEnd: bars[n - 1].date,
    startClose: bars[0].close,
    endClose: bars[n - 1].close,
    returnPct: Number(
      (((bars[n - 1].close - bars[0].close) / bars[0].close) * 100).toFixed(2)
    ),
    peakHigh: Math.max(...bars.map((b) => b.high)),
    peakDate: bars[0].date,
    troughLow: Math.min(...bars.map((b) => b.low)),
    troughDate: bars[n - 1].date,
    peakToTroughPct: -8,
    latestVolume: 10_000_000,
    averageVolume: 10_000_000,
    volumeZScore: 0,
    bars,
  };

  const drivers: MacroDriverSnapshot[] = [
    {
      seriesId: "DFII10",
      label: "US 10Y TIPS Real Yield",
      unit: "pct_points",
      source: "https://fred.stlouisfed.org/series/DFII10",
      windowStart: realYieldPts[0].date,
      windowEnd: realYieldPts[n - 1].date,
      startValue: realYieldPts[0].value,
      endValue: realYieldPts[n - 1].value,
      delta: Number((realYieldPts[n - 1].value - realYieldPts[0].value).toFixed(4)),
      deltaPct: 0,
      points: realYieldPts,
    },
    {
      seriesId: "DTWEXBGS",
      label: "Nominal Broad US Dollar Index",
      unit: "index",
      source: "https://fred.stlouisfed.org/series/DTWEXBGS",
      windowStart: dxyPts[0].date,
      windowEnd: dxyPts[n - 1].date,
      startValue: dxyPts[0].value,
      endValue: dxyPts[n - 1].value,
      delta: Number((dxyPts[n - 1].value - dxyPts[0].value).toFixed(4)),
      deltaPct: 0,
      points: dxyPts,
    },
  ];

  return { priceWindow, drivers, n };
}

describe("QuantAttributionService (OLS Factor Attribution + Residual Isolation)", () => {
  const service = new QuantAttributionService();

  it("recovers exact inverse real-yield & USD betas with near-zero residual on a pure macro move", () => {
    const { priceWindow, drivers, n } = buildSyntheticFixture(0);
    const report = service.analyze({ priceWindow, drivers, evaluationDays: 5 });

    expect(report.alignedObservations).toBe(n - 1);
    expect(report.rSquared).toBeGreaterThan(0.98);
    expect(Math.abs(report.unexplainedResidualPct)).toBeLessThan(0.25);

    const ry = report.factors.find((f) => f.factorId === "DFII10")!;
    const dxy = report.factors.find((f) => f.factorId === "DTWEXBGS")!;
    expect(ry.olsBeta).toBeCloseTo(-6.0, 1);
    expect(dxy.olsBeta).toBeCloseTo(-0.9, 1);
    expect(ry.statisticallySignificant).toBe(true);
    expect(dxy.statisticallySignificant).toBe(true);
  });

  it("isolates an explicit unexplained residual when an idiosyncratic non-macro shock hits", () => {
    const { priceWindow, drivers } = buildSyntheticFixture(-3.5);
    const report = service.analyze({ priceWindow, drivers, evaluationDays: 5 });

    const ry = report.factors.find((f) => f.factorId === "DFII10")!;
    expect(ry.olsBeta).toBeLessThan(-3);
    expect(ry.statisticallySignificant).toBe(true);
    // Final-day -3.5% idiosyncratic shock must surface clearly in the unexplained residual
    expect(report.unexplainedResidualPct).toBeLessThan(-2.5);
  });
});
