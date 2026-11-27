import * as vm from "node:vm";
import {
  linearRegression,
  mean,
  median,
  quantile,
  sampleCorrelation,
  sampleCovariance,
  sampleStandardDeviation,
  sampleVariance,
} from "simple-statistics";
import { EconometricsService } from "./econometrics.service";
import { PortfolioRiskService } from "./portfolio-risk.service";

const SANDBOX_TIMEOUT_MS = 1500;
const MAX_CODE_CHARS = 8000;
const econometrics = new EconometricsService();
const portfolioRisk = new PortfolioRiskService();

function computeMaxDrawdownPct(closes: number[]): number {
  if (closes.length < 2) return 0;
  let peak = closes[0];
  let maxDd = 0;
  for (const c of closes) {
    if (c > peak) peak = c;
    const dd = ((c - peak) / Math.max(1e-9, peak)) * 100;
    if (dd < maxDd) maxDd = dd;
  }
  return Number(maxDd.toFixed(2));
}

function computeAnnualizedVolPct(dailyReturnsPct: number[]): number {
  if (dailyReturnsPct.length < 2) return 0;
  return Number((sampleStandardDeviation(dailyReturnsPct) * Math.sqrt(252)).toFixed(2));
}

function computeSharpe(dailyReturnsPct: number[], annualRiskFreePct = 4.25): number {
  if (dailyReturnsPct.length < 2) return 0;
  const rfDaily = annualRiskFreePct / 252;
  const excess = dailyReturnsPct.map((r) => r - rfDaily);
  const std = sampleStandardDeviation(excess);
  if (std < 1e-12) return 0;
  return Number(((mean(excess) / std) * Math.sqrt(252)).toFixed(3));
}

function computeSortino(dailyReturnsPct: number[], annualRiskFreePct = 4.25): number {
  if (dailyReturnsPct.length < 2) return 0;
  const rfDaily = annualRiskFreePct / 252;
  const excess = dailyReturnsPct.map((r) => r - rfDaily);
  const downside = excess.filter((r) => r < 0);
  if (downside.length === 0) return 0;
  const downDev = Math.sqrt(
    downside.reduce((sum, r) => sum + r * r, 0) / excess.length
  );
  if (downDev < 1e-12) return 0;
  return Number(((mean(excess) / downDev) * Math.sqrt(252)).toFixed(3));
}

function computeHistoricalVaR(dailyReturnsPct: number[], confidence = 0.95): number {
  if (dailyReturnsPct.length < 5) return 0;
  const sorted = [...dailyReturnsPct].sort((a, b) => a - b);
  return Number(quantile(sorted, Math.max(0.001, Math.min(0.5, 1 - confidence))).toFixed(3));
}

function computeCVaR(dailyReturnsPct: number[], confidence = 0.95): number {
  if (dailyReturnsPct.length < 5) return 0;
  const sorted = [...dailyReturnsPct].sort((a, b) => a - b);
  const cutoff = Math.max(1, Math.floor(sorted.length * (1 - confidence)));
  return Number(mean(sorted.slice(0, cutoff)).toFixed(3));
}

function computeRollingCorrelation(
  a: number[],
  b: number[],
  window = 20
): number[] {
  const n = Math.min(a.length, b.length);
  const out: number[] = [];
  for (let i = window; i <= n; i++) {
    const sliceA = a.slice(i - window, i);
    const sliceB = b.slice(i - window, i);
    const sdA = sampleStandardDeviation(sliceA);
    const sdB = sampleStandardDeviation(sliceB);
    out.push(
      sdA > 1e-12 && sdB > 1e-12
        ? Number(sampleCorrelation(sliceA, sliceB).toFixed(3))
        : 0
    );
  }
  return out;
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

function computeOls(y: number[], Xcols: number[][]): {
  intercept: number;
  betas: number[];
  rSquared: number;
  residuals: number[];
} {
  const n = y.length;
  const k = Xcols.length;
  if (n < k + 2 || k === 0) {
    return { intercept: 0, betas: [], rSquared: 0, residuals: [] };
  }
  const p = k + 1;
  const XtX = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const Xty = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) {
    const row = [1, ...Xcols.map((col) => col[i])];
    for (let r = 0; r < p; r++) {
      Xty[r] += row[r] * y[i];
      for (let c = 0; c < p; c++) XtX[r][c] += row[r] * row[c];
    }
  }
  for (let r = 1; r < p; r++) XtX[r][r] += 1e-6;
  const coef = solveLinear(XtX, Xty);
  const yBar = mean(y);
  let ssTot = 0;
  let ssRes = 0;
  const residuals: number[] = [];
  for (let i = 0; i < n; i++) {
    let pred = coef[0];
    for (let j = 0; j < k; j++) pred += coef[j + 1] * Xcols[j][i];
    const res = y[i] - pred;
    residuals.push(Number(res.toFixed(4)));
    ssRes += res * res;
    ssTot += (y[i] - yBar) ** 2;
  }
  const rSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;
  return {
    intercept: Number(coef[0].toFixed(4)),
    betas: coef.slice(1).map((b) => Number(b.toFixed(4))),
    rSquared: Number(rSquared.toFixed(4)),
    residuals,
  };
}

type DatedPoint = { date: string; value?: number; close?: number };

function toDateValueMap(pts: DatedPoint[] | undefined): Map<string, number> {
  const m = new Map<string, number>();
  if (!Array.isArray(pts)) return m;
  for (const pt of pts) {
    if (!pt || typeof pt !== "object" || typeof pt.date !== "string") continue;
    const v =
      typeof pt.value === "number"
        ? pt.value
        : typeof pt.close === "number"
          ? pt.close
          : NaN;
    if (Number.isFinite(v)) m.set(pt.date, v);
  }
  return m;
}

/**
 * Aligns dated series by overlapping trading dates.
 * Supports BOTH calling styles:
 * 1. Object map: `alignSeries({ nvda: DATA.prices.NVDA.datedReturns, qqq: DATA.prices.QQQ.datedReturns })`
 * 2. Positional arrays: `alignSeries(arrA, arrB)` -> returns `{ dates, a, b, seriesA, seriesB, series }`
 */
function alignDatedSeries(
  first: Record<string, DatedPoint[]> | DatedPoint[],
  second?: DatedPoint[]
): {
  dates: string[];
  series: Record<string, number[]>;
  a?: number[];
  b?: number[];
  seriesA?: number[];
  seriesB?: number[];
} {
  if (Array.isArray(first)) {
    const mapA = toDateValueMap(first);
    const mapB = toDateValueMap(second);
    const commonDates = Array.from(mapA.keys())
      .filter((d) => mapB.has(d))
      .sort();
    const a = commonDates.map((d) => mapA.get(d)!);
    const b = commonDates.map((d) => mapB.get(d)!);
    return {
      dates: commonDates,
      a,
      b,
      seriesA: a,
      seriesB: b,
      series: { a, b },
    };
  }

  if (!first || typeof first !== "object") {
    return { dates: [], series: {} };
  }

  const keys = Object.keys(first);
  if (keys.length === 0) return { dates: [], series: {} };
  const maps = keys.map((k) => toDateValueMap(first[k]));
  const commonDates = Array.from(maps[0].keys())
    .filter((d) => maps.every((m) => m.has(d)))
    .sort();
  const series: Record<string, number[]> = {};
  keys.forEach((k, idx) => {
    series[k] = commonDates.map((d) => maps[idx].get(d)!);
  });
  return { dates: commonDates, series };
}

/**
 * Polymorphic simple linear regression:
 * Supports BOTH `linearRegression([[x1, y1], ...])` AND `linearRegression(xArr, yArr)`.
 */
function computeLinearRegression(
  xOrPairs: number[] | Array<[number, number]>,
  yArr?: number[]
): { m: number; b: number; slope: number; intercept: number; rSquared: number } {
  let pairs: Array<[number, number]> = [];
  if (Array.isArray(yArr) && Array.isArray(xOrPairs)) {
    const xNums = xOrPairs as number[];
    const n = Math.min(xNums.length, yArr.length);
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(xNums[i]) && Number.isFinite(yArr[i])) {
        pairs.push([xNums[i], yArr[i]]);
      }
    }
  } else if (Array.isArray(xOrPairs)) {
    pairs = (xOrPairs as Array<[number, number]>).filter(
      (p) =>
        Array.isArray(p) &&
        p.length >= 2 &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1])
    );
  }

  if (pairs.length < 2) {
    return { m: 0, b: 0, slope: 0, intercept: 0, rSquared: 0 };
  }

  const { m, b } = linearRegression(pairs);
  const xs = pairs.map((p) => p[0]);
  const ys = pairs.map((p) => p[1]);
  const corr =
    sampleStandardDeviation(xs) > 1e-12 && sampleStandardDeviation(ys) > 1e-12
      ? sampleCorrelation(xs, ys)
      : 0;
  const r2 = Number((corr * corr).toFixed(4));
  const slope = Number((Number.isFinite(m) ? m : 0).toFixed(4));
  const intercept = Number((Number.isFinite(b) ? b : 0).toFixed(4));
  return { m: slope, b: intercept, slope, intercept, rSquared: r2 };
}

/**
 * Strictly isolated Quantitative Proof Engine (`node:vm`, 1500ms timeout, zero fs/network/process).
 * Allows Gemini 4 to execute ANY custom financial/statistical proof against live injected
 * market prices, official FRED macro series, and the active investor's portfolio.
 */
export class QuantSandboxService {
  execute(params: {
    code: string;
    data: Record<string, unknown>;
  }): { result: unknown; executionMs: number } {
    const code = params.code.trim();
    if (!code) throw new Error("Empty quantitative code.");
    if (code.length > MAX_CODE_CHARS) {
      throw new Error(`Code exceeds max safe length (${MAX_CODE_CHARS} chars).`);
    }
    if (/\b(require|process|globalThis|import|eval|Function|constructor)\b/.test(code)) {
      throw new Error(
        "Forbidden identifier in quant sandbox. Use only pure math on DATA and MATH."
      );
    }

    // Clone data into plain JSON values so no host prototype or closure leaks into the VM
    const safeDataJson = JSON.stringify(params.data);

    const sandboxGlobals = {
      __DATA_JSON__: safeDataJson,
      MATH: Object.freeze({
        mean,
        median,
        std: sampleStandardDeviation,
        variance: sampleVariance,
        correlation: sampleCorrelation,
        covariance: sampleCovariance,
        quantile,
        linearRegression: computeLinearRegression,
        maxDrawdownPct: computeMaxDrawdownPct,
        annualizedVolPct: computeAnnualizedVolPct,
        sharpeRatio: computeSharpe,
        sortinoRatio: computeSortino,
        historicalVaR: computeHistoricalVaR,
        cvar: computeCVaR,
        rollingCorrelation: computeRollingCorrelation,
        olsRegression: computeOls,
        shrinkageCovariance: (seriesRows: number[][], intensity?: number) =>
          portfolioRisk.computeShrinkageCovariance(seriesRows, intensity),
        alignSeries: alignDatedSeries,
        madZScore: (s: number[], val?: number) => econometrics.madZScore(s, val),
        spearman: (a: number[], b: number[]) => econometrics.spearmanCorrelation(a, b),
        partialCorrelation: (x: number[], y: number[], z: number[]) =>
          econometrics.partialCorrelation(x, y, z),
        grangerTest: (x: number[], y: number[], maxLag?: number) =>
          econometrics.grangerTest(x, y, maxLag),
        outOfSampleCheck: (x: number[], y: number[]) =>
          econometrics.validateOutOfSample(x, y),
        eventStudy: (p: {
          assetReturnsPct: number[];
          benchmarkReturnsPct: number[];
          eventIndex: number;
          preWindowDays?: number;
          postWindowDays?: number;
        }) => econometrics.eventStudy(p),
      }),
    };

    const context = vm.createContext(sandboxGlobals, {
      codeGeneration: { strings: false, wasm: false },
      microtaskMode: "afterEvaluate",
    });

    const wrapped = `"use strict";
const DATA = Object.freeze(JSON.parse(__DATA_JSON__));
(function() {
${code}
})()`;

    const start = Date.now();
    const script = new vm.Script(wrapped, { filename: "meridian-quant-proof.js" });
    const rawOutput = script.runInContext(context, {
      timeout: SANDBOX_TIMEOUT_MS,
    });

    const executionMs = Math.max(1, Date.now() - start);
    // Serialize output safely back to plain JSON
    const serialized =
      rawOutput === undefined ? null : JSON.parse(JSON.stringify(rawOutput));
    return { result: serialized, executionMs };
  }
}
