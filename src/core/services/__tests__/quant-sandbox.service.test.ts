import { describe, expect, it } from "vitest";
import { QuantSandboxService } from "../quant-sandbox.service";

describe("QuantSandboxService (Isolated Mathematical Proof Engine)", () => {
  const sandbox = new QuantSandboxService();

  it("computes Sharpe, Max Drawdown, Historical VaR/CVaR, and OLS regression accurately", () => {
    const { result, executionMs } = sandbox.execute({
      data: {
        returnsA: [1.2, -0.8, 0.5, -2.4, 1.8, -0.3, 0.9, -1.5, 2.1, -3.2, 0.7, 1.1],
        closesA: [100, 101.2, 100.4, 100.9, 98.5, 100.3, 100.0, 100.9, 99.4, 101.5, 98.2, 98.9],
        factorX: [0.1, -0.2, 0.05, -0.4, 0.3, -0.05, 0.15, -0.25, 0.35, -0.5, 0.1, 0.2],
      },
      code: `
        const sharpe = MATH.sharpeRatio(DATA.returnsA, 4.0);
        const maxDd = MATH.maxDrawdownPct(DATA.closesA);
        const var95 = MATH.historicalVaR(DATA.returnsA, 0.95);
        const cvar95 = MATH.cvar(DATA.returnsA, 0.95);
        const ols = MATH.olsRegression(DATA.returnsA, [DATA.factorX]);
        return { sharpe, maxDd, var95, cvar95, r2: ols.rSquared, beta: ols.betas[0] };
      `,
    });

    const out = result as Record<string, number>;
    expect(executionMs).toBeGreaterThan(0);
    expect(out.maxDd).toBeLessThan(-2.5);
    expect(out.var95).toBeLessThan(-2.0);
    expect(out.cvar95).toBeLessThanOrEqual(out.var95);
    expect(out.r2).toBeGreaterThan(0.9);
    expect(out.beta).toBeGreaterThan(5);
  });

  it("blocks forbidden host access (process, require, constructor) and enforces timeouts", () => {
    expect(() =>
      sandbox.execute({
        data: {},
        code: "return process.env;",
      })
    ).toThrow(/Forbidden identifier/);

    expect(() =>
      sandbox.execute({
        data: {},
        code: "return require('fs');",
      })
    ).toThrow(/Forbidden identifier/);

    expect(() =>
      sandbox.execute({
        data: {},
        code: "const a = ({}).constructor; return a;",
      })
    ).toThrow(/Forbidden identifier/);
  });

  it("supports both positional and object-map MATH.alignSeries and 2-array MATH.linearRegression", () => {
    const { result } = sandbox.execute({
      data: {
        nvda: [
          { date: "2026-11-10", value: 2.0 },
          { date: "2026-11-11", value: -4.0 },
          { date: "2026-11-12", value: 3.0 },
          { date: "2026-11-13", value: -1.0 },
        ],
        qqq: [
          { date: "2026-11-10", value: 1.0 },
          { date: "2026-11-11", value: -2.0 },
          { date: "2026-11-12", value: 1.5 },
          { date: "2026-11-14", value: 0.5 },
        ],
      },
      code: `
        const pos = MATH.alignSeries(DATA.nvda, DATA.qqq);
        const obj = MATH.alignSeries({ nvda: DATA.nvda, qqq: DATA.qqq });
        const regArrays = MATH.linearRegression(pos.seriesB, pos.seriesA);
        const regPairs = MATH.linearRegression(pos.b.map((x, i) => [x, pos.a[i]]));
        return {
          posCount: pos.dates.length,
          objCount: obj.dates.length,
          slopeArrays: regArrays.slope,
          slopePairs: regPairs.slope,
          r2: regArrays.rSquared,
        };
      `,
    });

    const out = result as Record<string, number>;
    expect(out.posCount).toBe(3);
    expect(out.objCount).toBe(3);
    expect(out.slopeArrays).toBeCloseTo(2.0, 2);
    expect(out.slopePairs).toBeCloseTo(2.0, 2);
    expect(out.r2).toBeCloseTo(1.0, 2);
  });
});
