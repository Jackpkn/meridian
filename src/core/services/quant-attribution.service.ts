import {
  mean,
  sampleCorrelation,
  sampleStandardDeviation,
} from "simple-statistics";
import type {
  MacroDriverSnapshot,
  MarketMoveWindow,
  QuantAttributionReport,
  QuantFactorResult,
} from "../domain/market";

/** Standard normal CDF approximation (Abramowitz & Stegun 7.1.26) for two-tailed p-values. */
function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-x * x);
  const cdf = 1 - 0.5 * erfc;
  return z >= 0 ? cdf : 1 - cdf;
}

function twoTailedPValue(tStat: number): number {
  if (!Number.isFinite(tStat)) return 1;
  return Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(tStat)))));
}

/** Solve A * x = b via Gaussian elimination with partial pivoting + small ridge jitter for stability. */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) return new Array<number>(n).fill(0);

    for (let c = col; c <= n; c++) M[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function invertMatrix(A: number[][]): number[][] {
  const n = A.length;
  const inv: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0)
  );
  for (let col = 0; col < n; col++) {
    const e = new Array<number>(n).fill(0);
    e[col] = 1;
    const x = solveLinearSystem(A, e);
    for (let r = 0; r < n; r++) inv[r][col] = x[r];
  }
  return inv;
}

/** Benjamini-Hochberg False Discovery Rate adjustment for multiple-factor testing. */
function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, idx) => ({ p, idx })).sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m).fill(1);
  let runningMin = 1;
  for (let i = m - 1; i >= 0; i--) {
    const rank = i + 1;
    const val = Math.min(1, (indexed[i].p * m) / rank);
    runningMin = Math.min(runningMin, val);
    adjusted[indexed[i].idx] = Number(runningMin.toFixed(4));
  }
  return adjusted;
}

/**
 * Pure domain quantitative attribution engine (zero I/O):
 * Aligns target asset returns against candidate macro factors, runs multivariate OLS regression,
 * applies Benjamini-Hochberg FDR multiple-testing correction, and isolates the unexplained residual %.
 */
export class QuantAttributionService {
  analyze(params: {
    priceWindow: MarketMoveWindow;
    drivers: MacroDriverSnapshot[];
    evaluationDays?: number;
  }): QuantAttributionReport {
    const { priceWindow, drivers } = params;
    const bars = priceWindow.bars;
    const evalDays = Math.min(
      Math.max(2, params.evaluationDays ?? Math.min(10, bars.length - 1)),
      Math.max(1, bars.length - 1)
    );

    if (bars.length < 6 || drivers.length === 0) {
      return {
        targetSymbol: priceWindow.resolvedSymbol,
        windowStart: priceWindow.windowStart,
        windowEnd: priceWindow.windowEnd,
        alignedObservations: 0,
        actualReturnPct: priceWindow.returnPct,
        totalExplainedReturnPct: 0,
        unexplainedResidualPct: priceWindow.returnPct,
        rSquared: 0,
        factors: [],
        caveat:
          "Insufficient aligned daily observations to run statistical factor attribution.",
      };
    }

    // Build lookup maps with forward-fill for holiday mismatches across exchanges/FRED
    const driverLookups = drivers.map((d) => {
      const sorted = [...d.points].sort((a, b) => a.date.localeCompare(b.date));
      return { driver: d, sorted };
    });

    const getPriorOrExact = (
      sorted: Array<{ date: string; value: number }>,
      date: string
    ): number | null => {
      let latest: number | null = null;
      for (const p of sorted) {
        if (p.date <= date) latest = p.value;
        else break;
      }
      return latest;
    };

    // Construct daily return (target in %) and daily factor change series
    const y: number[] = [];
    const Xcols: number[][] = drivers.map(() => []);
    const alignedDates: string[] = [];

    for (let i = 1; i < bars.length; i++) {
      const prevBar = bars[i - 1];
      const currBar = bars[i];
      if (prevBar.close <= 0) continue;

      const factorChanges: number[] = [];
      let valid = true;
      for (const { driver, sorted } of driverLookups) {
        const vPrev = getPriorOrExact(sorted, prevBar.date);
        const vCurr = getPriorOrExact(sorted, currBar.date);
        if (vPrev === null || vCurr === null) {
          valid = false;
          break;
        }
        const change =
          driver.unit === "pct_points" || driver.unit === "percent"
            ? vCurr - vPrev
            : vPrev !== 0
              ? ((vCurr - vPrev) / vPrev) * 100
              : 0;
        factorChanges.push(change);
      }

      if (!valid) continue;
      const targetRetPct = ((currBar.close - prevBar.close) / prevBar.close) * 100;
      y.push(targetRetPct);
      factorChanges.forEach((v, idx) => Xcols[idx].push(v));
      alignedDates.push(currBar.date);
    }

    const n = y.length;
    const k = drivers.length;
    if (n < k + 4) {
      return {
        targetSymbol: priceWindow.resolvedSymbol,
        windowStart: priceWindow.windowStart,
        windowEnd: priceWindow.windowEnd,
        alignedObservations: n,
        actualReturnPct: priceWindow.returnPct,
        totalExplainedReturnPct: 0,
        unexplainedResidualPct: priceWindow.returnPct,
        rSquared: 0,
        factors: [],
        caveat: `Only ${n} aligned observations available; need at least ${k + 4} for stable OLS attribution.`,
      };
    }

    // Design matrix with intercept column [1, x_1, ..., x_k]
    const p = k + 1;
    const XtX: number[][] = Array.from({ length: p }, () =>
      new Array<number>(p).fill(0)
    );
    const Xty = new Array<number>(p).fill(0);

    for (let i = 0; i < n; i++) {
      const row = [1, ...Xcols.map((col) => col[i])];
      for (let r = 0; r < p; r++) {
        Xty[r] += row[r] * y[i];
        for (let c = 0; c < p; c++) {
          XtX[r][c] += row[r] * row[c];
        }
      }
    }
    // Tiny ridge regularization on non-intercept diagonals to avoid singular collinearity
    for (let r = 1; r < p; r++) XtX[r][r] += 1e-6;

    const beta = solveLinearSystem(XtX, Xty);
    const yBar = mean(y);
    let ssTot = 0;
    let ssRes = 0;

    for (let i = 0; i < n; i++) {
      let pred = beta[0];
      for (let j = 0; j < k; j++) pred += beta[j + 1] * Xcols[j][i];
      ssRes += (y[i] - pred) ** 2;
      ssTot += (y[i] - yBar) ** 2;
    }

    const rSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;
    const sigma2 = ssRes / Math.max(1, n - p);
    const cov = invertMatrix(XtX);

    // Measure actual move over the recent evaluation window
    const evalStartIdx = Math.max(0, bars.length - 1 - evalDays);
    const evalStartBar = bars[evalStartIdx];
    const evalEndBar = bars[bars.length - 1];
    const actualEvalReturnPct = Number(
      (((evalEndBar.close - evalStartBar.close) / Math.max(1e-9, evalStartBar.close)) * 100).toFixed(2)
    );

    const rawPValues: number[] = [];
    const preFactors = drivers.map((driver, j) => {
      const col = Xcols[j];
      const corr =
        sampleStandardDeviation(col) > 1e-12 && sampleStandardDeviation(y) > 1e-12
          ? sampleCorrelation(col, y)
          : 0;
      const b = beta[j + 1];
      const se = Math.sqrt(Math.max(1e-12, sigma2 * Math.max(0, cov[j + 1][j + 1])));
      const tStat = b / se;
      const pVal = twoTailedPValue(tStat);
      rawPValues.push(pVal);

      const { sorted } = driverLookups[j];
      const startVal = getPriorOrExact(sorted, evalStartBar.date) ?? driver.startValue;
      const endVal = getPriorOrExact(sorted, evalEndBar.date) ?? driver.endValue;
      const factorMove =
        driver.unit === "pct_points" || driver.unit === "percent"
          ? endVal - startVal
          : startVal !== 0
            ? ((endVal - startVal) / startVal) * 100
            : 0;

      const explainedPct = Number((b * factorMove).toFixed(2));
      return {
        driver,
        corr: Number(corr.toFixed(3)),
        beta: Number(b.toFixed(3)),
        tStat: Number(tStat.toFixed(2)),
        pVal: Number(pVal.toFixed(4)),
        factorMove: Number(factorMove.toFixed(3)),
        explainedPct,
      };
    });

    const fdrValues = benjaminiHochberg(rawPValues);

    const factors: QuantFactorResult[] = preFactors.map((f, idx) => {
      const fdr = fdrValues[idx] ?? 1;
      const sig = fdr < 0.1;
      const unitLabel =
        f.driver.unit === "pct_points" ? "pct pts" : "%";
      return {
        factorId: f.driver.seriesId,
        label: f.driver.label,
        unit: f.driver.unit,
        rollingCorrelation: f.corr,
        olsBeta: f.beta,
        tStatistic: f.tStat,
        pValue: f.pVal,
        fdrAdjustedPValue: fdr,
        statisticallySignificant: sig,
        factorMoveOverWindow: f.factorMove,
        explainedReturnPct: f.explainedPct,
        note: `${f.driver.label} moved ${f.factorMove >= 0 ? "+" : ""}${f.factorMove} ${unitLabel} (beta ${f.beta}, corr ${f.corr}, FDR p=${fdr})`,
      };
    });

    const totalExplainedReturnPct = Number(
      factors.reduce((sum, f) => sum + f.explainedReturnPct, 0).toFixed(2)
    );
    const unexplainedResidualPct = Number(
      (actualEvalReturnPct - totalExplainedReturnPct).toFixed(2)
    );

    return {
      targetSymbol: priceWindow.resolvedSymbol,
      windowStart: evalStartBar.date,
      windowEnd: evalEndBar.date,
      alignedObservations: n,
      actualReturnPct: actualEvalReturnPct,
      totalExplainedReturnPct,
      unexplainedResidualPct,
      rSquared: Number(rSquared.toFixed(3)),
      factors,
      caveat:
        "Statistical attribution measures historical linear co-movement, not proven causation. Any non-zero unexplained residual requires checking positioning, ETF flows, margin changes, or event catalysts.",
    };
  }
}
