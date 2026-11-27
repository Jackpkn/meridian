import { describe, expect, it } from "vitest";
import { EconometricsService } from "../econometrics.service";

describe("EconometricsService (MAD, Spearman, Partial Corr, Granger, OOS, Event Study)", () => {
  const econ = new EconometricsService();

  it("flags an extreme return anomaly with robust MAD z-score without distortion", () => {
    const normalReturns = [0.2, -0.3, 0.4, -0.1, 0.3, -0.2, 0.1, -0.4, 0.25, -0.15, 0.35, -8.2];
    const res = econ.madZScore(normalReturns);
    expect(res.isAnomaly).toBe(true);
    expect(res.zScore).toBeLessThan(-10);
  });

  it("computes Spearman rank correlation and removes shared market confounder via Partial Correlation", () => {
    const n = 40;
    const market = Array.from({ length: n }, (_, i) => Math.sin(i * 0.5) * 2);
    // X and Y move purely because of shared market factor + independent idiosyncratic noise
    const x = market.map((m, i) => m * 1.2 + Math.cos(i * 1.9) * 0.4);
    const y = market.map((m, i) => m * 1.1 + Math.sin(i * 2.7) * 0.4);

    const spearman = econ.spearmanCorrelation(x, y);
    const partial = econ.partialCorrelation(x, y, market);

    expect(spearman).toBeGreaterThan(0.8);
    // Once market confounder is removed, spurious X<->Y correlation collapses near 0
    expect(Math.abs(partial)).toBeLessThan(0.25);
  });

  it("detects lagged predictive information with Granger F-test and validates out-of-sample stability", () => {
    const n = 70;
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.45) + Math.cos(i * 0.9) * 0.6);
    const y = Array.from({ length: n }, (_, i) =>
      i === 0 ? 0 : 0.3 * (i > 1 ? Math.sin((i - 1) * 0.2) : 0) + 1.8 * x[i - 1] + Math.sin(i * 2.3) * 0.15
    );

    const granger = econ.grangerTest(x, y, 3);
    expect(granger.predictiveSignal).toBe(true);
    expect(granger.pValue).toBeLessThan(0.01);

    const oos = econ.validateOutOfSample(x.slice(0, -1), y.slice(1));
    expect(oos.signConsistent).toBe(true);
    expect(oos.passedValidation).toBe(true);
    expect(oos.outOfSampleR2).toBeGreaterThan(0.7);
  });

  it("measures statistically abnormal return (AR & CAR) on an event shock", () => {
    const n = 45;
    const bench = Array.from({ length: n }, (_, i) => Math.sin(i * 0.4) * 1.0);
    const asset = bench.map((b, i) => 0.05 + 1.4 * b + (i === 35 ? -9.5 : Math.cos(i * 1.7) * 0.2));

    const study = econ.eventStudy({
      assetReturnsPct: asset,
      benchmarkReturnsPct: bench,
      eventIndex: 35,
      preWindowDays: 1,
      postWindowDays: 2,
    });

    expect(study.beta).toBeCloseTo(1.4, 1);
    expect(study.eventDayAbnormalReturnPct).toBeLessThan(-8.5);
    expect(study.statisticallyAbnormal).toBe(true);
  });
});
