import {
  mean,
  median,
  sampleCorrelation,
  sampleStandardDeviation,
} from "simple-statistics";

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

/** Regularized incomplete beta approximation via Wilson-Hilferty F-distribution transform for p-values. */
function fTestPValue(fStat: number, df1: number, df2: number): number {
  if (!Number.isFinite(fStat) || fStat <= 0 || df1 <= 0 || df2 <= 0) return 1;
  // Paulson / Wilson-Hilferty normal approximation for F(df1, df2)
  const a = 2 / (9 * df1);
  const b = 2 / (9 * df2);
  const num = (1 - b) * Math.cbrt(fStat) - (1 - a);
  const den = Math.sqrt(a + b * Math.cbrt(fStat) ** 2);
  if (den < 1e-12) return 1;
  const z = num / den;
  return Number(Math.min(1, Math.max(0, 1 - normalCdf(z))).toFixed(4));
}

function solveLinear(A: number[][], b: number[]): number[] {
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
      const f = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function fitOlsSsr(y: number[], Xrows: number[][]): { coef: number[]; ssr: number; r2: number } {
  const n = y.length;
  const p = Xrows[0]?.length ?? 0;
  if (n <= p || p === 0) return { coef: [], ssr: Infinity, r2: 0 };

  const XtX = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const Xty = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) {
    const row = Xrows[i];
    for (let r = 0; r < p; r++) {
      Xty[r] += row[r] * y[i];
      for (let c = 0; c < p; c++) XtX[r][c] += row[r] * row[c];
    }
  }
  for (let r = 1; r < p; r++) XtX[r][r] += 1e-6;
  const coef = solveLinear(XtX, Xty);

  const yBar = mean(y);
  let ssr = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    let pred = 0;
    for (let j = 0; j < p; j++) pred += coef[j] * Xrows[i][j];
    ssr += (y[i] - pred) ** 2;
    sst += (y[i] - yBar) ** 2;
  }
  const r2 = sst > 1e-12 ? Math.max(0, Math.min(1, 1 - ssr / sst)) : 0;
  return { coef, ssr, r2 };
}

function averageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

/**
 * Pure institutional econometrics & statistical validation service (zero I/O):
 * - Robust MAD z-score anomaly detection (flags anomalies as investigation signals)
 * - Spearman rank correlation
 * - Partial correlation (controlling for shared market/macro confounders)
 * - Granger causality F-test (lags 1..maxLag)
 * - Rolling stability + out-of-sample split validation
 * - Event study Abnormal Returns AR_t = R_t - E(R_t) and CAR
 */
export class EconometricsService {
  /** Robust modified z-score: z_t = (x_t - median(x)) / (1.4826 * MAD(x)). */
  madZScore(series: number[], targetValue?: number): {
    median: number;
    mad: number;
    zScore: number;
    isAnomaly: boolean;
  } {
    if (series.length < 3) {
      return { median: 0, mad: 0, zScore: 0, isAnomaly: false };
    }
    const med = median(series);
    const absDevs = series.map((x) => Math.abs(x - med));
    const mad = median(absDevs);
    const val = targetValue ?? series[series.length - 1];
    const denom = 1.4826 * mad;
    const z = denom > 1e-12 ? (val - med) / denom : 0;
    return {
      median: Number(med.toFixed(4)),
      mad: Number(mad.toFixed(4)),
      zScore: Number(z.toFixed(3)),
      isAnomaly: Math.abs(z) >= 2.5,
    };
  }

  /** Outlier-resistant Spearman rank correlation. */
  spearmanCorrelation(x: number[], y: number[]): number {
    const n = Math.min(x.length, y.length);
    if (n < 4) return 0;
    const rx = averageRanks(x.slice(0, n));
    const ry = averageRanks(y.slice(0, n));
    if (sampleStandardDeviation(rx) < 1e-12 || sampleStandardDeviation(ry) < 1e-12) {
      return 0;
    }
    return Number(sampleCorrelation(rx, ry).toFixed(3));
  }

  /** Partial correlation r_{xy.z} removing the linear effect of confounder z (e.g. SPY or DXY). */
  partialCorrelation(x: number[], y: number[], z: number[]): number {
    const n = Math.min(x.length, y.length, z.length);
    if (n < 5) return 0;
    const xs = x.slice(0, n);
    const ys = y.slice(0, n);
    const zs = z.slice(0, n);
    if (
      sampleStandardDeviation(xs) < 1e-12 ||
      sampleStandardDeviation(ys) < 1e-12 ||
      sampleStandardDeviation(zs) < 1e-12
    ) {
      return 0;
    }
    const rxy = sampleCorrelation(xs, ys);
    const rxz = sampleCorrelation(xs, zs);
    const ryz = sampleCorrelation(ys, zs);
    const denom = Math.sqrt(Math.max(1e-12, (1 - rxz * rxz) * (1 - ryz * ryz)));
    return Number(Math.max(-1, Math.min(1, (rxy - rxz * ryz) / denom)).toFixed(3));
  }

  /**
   * Granger causality F-test testing whether lags 1..lag of `causeX` improve prediction of `effectY`
   * beyond lags 1..lag of `effectY` alone. Predictive signal only — does not prove causation.
   */
  grangerTest(causeX: number[], effectY: number[], maxLag = 3): {
    bestLag: number;
    fStatistic: number;
    pValue: number;
    predictiveSignal: boolean;
    resultsByLag: Array<{ lag: number; fStat: number; pValue: number }>;
    caveat: string;
  } {
    const n = Math.min(causeX.length, effectY.length);
    const resultsByLag: Array<{ lag: number; fStat: number; pValue: number }> = [];

    for (let lag = 1; lag <= Math.max(1, Math.min(5, maxLag)); lag++) {
      const m = n - lag;
      const df2 = m - (2 * lag + 1);
      if (df2 < 5) continue;

      const yTarget: number[] = [];
      const xRestricted: number[][] = [];
      const xUnrestricted: number[][] = [];

      for (let t = lag; t < n; t++) {
        yTarget.push(effectY[t]);
        const yLags = Array.from({ length: lag }, (_, l) => effectY[t - 1 - l]);
        const xLags = Array.from({ length: lag }, (_, l) => causeX[t - 1 - l]);
        xRestricted.push([1, ...yLags]);
        xUnrestricted.push([1, ...yLags, ...xLags]);
      }

      const restricted = fitOlsSsr(yTarget, xRestricted);
      const unrestricted = fitOlsSsr(yTarget, xUnrestricted);
      const fStat =
        unrestricted.ssr > 1e-12
          ? Math.max(0, ((restricted.ssr - unrestricted.ssr) / lag) / (unrestricted.ssr / df2))
          : 0;
      const pValue = fTestPValue(fStat, lag, df2);
      resultsByLag.push({
        lag,
        fStat: Number(fStat.toFixed(3)),
        pValue,
      });
    }

    const best =
      resultsByLag.sort((a, b) => a.pValue - b.pValue)[0] ?? {
        lag: 1,
        fStat: 0,
        pValue: 1,
      };

    return {
      bestLag: best.lag,
      fStatistic: best.fStat,
      pValue: best.pValue,
      predictiveSignal: best.pValue < 0.05 && best.fStat > 2.5,
      resultsByLag,
      caveat:
        "Granger F-test measures lagged predictive information under linear AR specification, not causal proof.",
    };
  }

  /**
   * Out-of-sample validation & rolling sign stability (70% train / 30% test split):
   * prevents overfitting spurious in-sample correlations into permanent graph edges.
   */
  validateOutOfSample(driverX: number[], targetY: number[]): {
    trainSize: number;
    testSize: number;
    inSampleCorr: number;
    outOfSampleCorr: number;
    inSampleBeta: number;
    outOfSampleR2: number;
    signConsistent: boolean;
    passedValidation: boolean;
  } {
    const n = Math.min(driverX.length, targetY.length);
    if (n < 16) {
      return {
        trainSize: 0,
        testSize: 0,
        inSampleCorr: 0,
        outOfSampleCorr: 0,
        inSampleBeta: 0,
        outOfSampleR2: 0,
        signConsistent: false,
        passedValidation: false,
      };
    }

    const split = Math.floor(n * 0.7);
    const xTrain = driverX.slice(0, split);
    const yTrain = targetY.slice(0, split);
    const xTest = driverX.slice(split, n);
    const yTest = targetY.slice(split, n);

    const trainFit = fitOlsSsr(
      yTrain,
      xTrain.map((x) => [1, x])
    );
    const [alpha = 0, beta = 0] = trainFit.coef;

    const yTestMean = mean(yTest);
    let ssRes = 0;
    let ssTot = 0;
    for (let i = 0; i < yTest.length; i++) {
      const pred = alpha + beta * xTest[i];
      ssRes += (yTest[i] - pred) ** 2;
      ssTot += (yTest[i] - yTestMean) ** 2;
    }
    const oosR2 = ssTot > 1e-12 ? Number((1 - ssRes / ssTot).toFixed(3)) : 0;

    const inCorr =
      sampleStandardDeviation(xTrain) > 1e-12 && sampleStandardDeviation(yTrain) > 1e-12
        ? Number(sampleCorrelation(xTrain, yTrain).toFixed(3))
        : 0;
    const outCorr =
      sampleStandardDeviation(xTest) > 1e-12 && sampleStandardDeviation(yTest) > 1e-12
        ? Number(sampleCorrelation(xTest, yTest).toFixed(3))
        : 0;

    const signConsistent = Math.sign(inCorr) !== 0 && Math.sign(inCorr) === Math.sign(outCorr);
    const passedValidation =
      signConsistent && Math.abs(outCorr) >= 0.2 && oosR2 > 0;

    return {
      trainSize: xTrain.length,
      testSize: xTest.length,
      inSampleCorr: inCorr,
      outOfSampleCorr: outCorr,
      inSampleBeta: Number(beta.toFixed(4)),
      outOfSampleR2: oosR2,
      signConsistent,
      passedValidation,
    };
  }

  /**
   * Market-Model Event Study:
   * Estimates E(R_t) = alpha + beta * R_benchmark_t on pre-event estimation window,
   * then computes Abnormal Returns AR_t = R_t - E(R_t) and Cumulative Abnormal Return (CAR).
   */
  eventStudy(params: {
    assetReturnsPct: number[];
    benchmarkReturnsPct: number[];
    eventIndex: number;
    preWindowDays?: number;
    postWindowDays?: number;
  }): {
    alpha: number;
    beta: number;
    eventDayAbnormalReturnPct: number;
    cumulativeAbnormalReturnPct: number;
    carTStatistic: number;
    statisticallyAbnormal: boolean;
    windowAbnormalReturnsPct: number[];
  } {
    const { assetReturnsPct, benchmarkReturnsPct, eventIndex } = params;
    const preDays = params.preWindowDays ?? 1;
    const postDays = params.postWindowDays ?? 3;
    const estEnd = Math.max(10, eventIndex - preDays - 1);

    const yEst = assetReturnsPct.slice(0, estEnd);
    const xEst = benchmarkReturnsPct.slice(0, estEnd);
    const fit = fitOlsSsr(
      yEst,
      xEst.map((x) => [1, x])
    );
    const [alpha = 0, beta = 1] = fit.coef;
    const sigma = Math.sqrt(Math.max(1e-9, fit.ssr / Math.max(1, yEst.length - 2)));

    const winStart = Math.max(0, eventIndex - preDays);
    const winEnd = Math.min(
      Math.min(assetReturnsPct.length, benchmarkReturnsPct.length) - 1,
      eventIndex + postDays
    );

    const arWindow: number[] = [];
    let eventDayAr = 0;
    for (let t = winStart; t <= winEnd; t++) {
      const expected = alpha + beta * benchmarkReturnsPct[t];
      const ar = Number((assetReturnsPct[t] - expected).toFixed(3));
      arWindow.push(ar);
      if (t === eventIndex) eventDayAr = ar;
    }

    const car = Number(arWindow.reduce((s, v) => s + v, 0).toFixed(3));
    const carT = Number((car / Math.max(1e-9, sigma * Math.sqrt(Math.max(1, arWindow.length)))).toFixed(2));

    return {
      alpha: Number(alpha.toFixed(4)),
      beta: Number(beta.toFixed(4)),
      eventDayAbnormalReturnPct: eventDayAr,
      cumulativeAbnormalReturnPct: car,
      carTStatistic: carT,
      statisticallyAbnormal: Math.abs(carT) >= 1.96,
      windowAbnormalReturnsPct: arWindow,
    };
  }
}
