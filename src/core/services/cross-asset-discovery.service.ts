import { sampleCorrelation, sampleStandardDeviation } from "simple-statistics";
import type {
  CrossAssetDiscoveryReport,
  CrossAssetSignal,
  EconomicLink,
} from "../domain/cross-asset";
import type { MarketMoveWindow } from "../domain/market";
import { EconomicGraphService } from "./economic-graph.service";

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

function corrPValue(r: number, n: number): number {
  if (n < 5 || !Number.isFinite(r)) return 1;
  const clamped = Math.max(-0.9999, Math.min(0.9999, r));
  const t = Math.abs(clamped) * Math.sqrt((n - 2) / Math.max(1e-9, 1 - clamped * clamped));
  return Math.min(1, Math.max(0, 2 * (1 - normalCdf(t))));
}

function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, idx) => ({ p, idx })).sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m).fill(1);
  let minSoFar = 1;
  for (let i = m - 1; i >= 0; i--) {
    minSoFar = Math.min(minSoFar, Math.min(1, (indexed[i].p * m) / (i + 1)));
    adjusted[indexed[i].idx] = Number(minSoFar.toFixed(4));
  }
  return adjusted;
}

function safeCorr(a: number[], b: number[]): number {
  if (a.length < 4 || a.length !== b.length) return 0;
  if (sampleStandardDeviation(a) < 1e-12 || sampleStandardDeviation(b) < 1e-12) {
    return 0;
  }
  return Number(sampleCorrelation(a, b).toFixed(3));
}

function toDailyReturns(win: MarketMoveWindow): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 1; i < win.bars.length; i++) {
    const prev = win.bars[i - 1];
    const curr = win.bars[i];
    if (prev.close > 0) {
      map.set(curr.date, ((curr.close - prev.close) / prev.close) * 100);
    }
  }
  return map;
}

/**
 * Layer 2 Quantitative Cross-Asset Discovery Service (Pure Domain, Zero I/O):
 * Scans direct & indirect cross-asset series against a target asset, computes
 * contemporaneous + 1-day lead/lag correlations with Benjamini-Hochberg FDR correction,
 * and flags unexpected regime divergences.
 */
export class CrossAssetDiscoveryService {
  constructor(private readonly graph = new EconomicGraphService()) {}

  discover(params: {
    target: MarketMoveWindow;
    candidates: Array<{ link: EconomicLink; window: MarketMoveWindow }>;
    evaluationDays?: number;
  }): CrossAssetDiscoveryReport {
    const targetCategory = this.graph.classifyAsset(params.target.requestedSymbol);
    const targetReturns = toDailyReturns(params.target);
    const evalDays = Math.min(
      Math.max(3, params.evaluationDays ?? 10),
      Math.max(1, params.target.bars.length - 1)
    );
    const evalStartBar = params.target.bars[Math.max(0, params.target.bars.length - 1 - evalDays)];
    const evalEndBar = params.target.bars[params.target.bars.length - 1];
    const targetEvalReturnPct = Number(
      (((evalEndBar.close - evalStartBar.close) / Math.max(1e-9, evalStartBar.close)) * 100).toFixed(2)
    );

    const rawSignals = params.candidates.map(({ link, window }) => {
      const candReturns = toDailyReturns(window);
      const dates = Array.from(targetReturns.keys())
        .filter((d) => candReturns.has(d))
        .sort();

      const tArr = dates.map((d) => targetReturns.get(d)!);
      const cArr = dates.map((d) => candReturns.get(d)!);
      const sameDay = safeCorr(cArr, tArr);
      // Driver on day t-1 predicting target on day t
      const driverLeads = safeCorr(cArr.slice(0, -1), tArr.slice(1));
      // Target on day t-1 predicting driver on day t
      const targetLeads = safeCorr(tArr.slice(0, -1), cArr.slice(1));

      const maxAbs = Math.max(Math.abs(sameDay), Math.abs(driverLeads));
      const dominantCorr = Math.abs(driverLeads) > Math.abs(sameDay) + 0.12 ? driverLeads : sameDay;
      const pVal = corrPValue(dominantCorr, dates.length);

      // Candidate return over the matching evaluation window
      const candStart =
        window.bars.find((b) => b.date >= evalStartBar.date) ?? window.bars[0];
      const candEnd = window.bars[window.bars.length - 1];
      const candEvalRet = Number(
        (((candEnd.close - candStart.close) / Math.max(1e-9, candStart.close)) * 100).toFixed(2)
      );

      let leadLagNote = "Contemporaneous co-movement";
      if (Math.abs(driverLeads) > Math.abs(sameDay) + 0.12 && Math.abs(driverLeads) >= 0.25) {
        leadLagNote = `Driver led ${params.target.requestedSymbol} by 1 trading day (corr ${driverLeads})`;
      } else if (Math.abs(targetLeads) > Math.abs(sameDay) + 0.12 && Math.abs(targetLeads) >= 0.25) {
        leadLagNote = `${params.target.requestedSymbol} led driver by 1 day — likely reaction, not root cause`;
      }

      let divergenceFlag: string | null = null;
      if (link.expectedSign === "positive" && sameDay < -0.25) {
        divergenceFlag = `Regime divergence: historically positive link turned inverse (${sameDay})`;
      } else if (link.expectedSign === "negative" && sameDay > 0.25) {
        divergenceFlag = `Regime divergence: historically inverse link turned positive (${sameDay})`;
      }

      return {
        link,
        candEvalRet,
        sameDay,
        driverLeads,
        targetLeads,
        leadLagNote,
        pVal: Number(pVal.toFixed(4)),
        n: dates.length,
        maxAbs,
        divergenceFlag,
      };
    });

    const fdr = benjaminiHochberg(rawSignals.map((s) => s.pVal));

    const signals: CrossAssetSignal[] = rawSignals.map((s, idx) => {
      const fdrVal = fdr[idx] ?? 1;
      const sig = fdrVal < 0.1 && s.n >= 10;
      return {
        symbol: s.link.symbol,
        label: s.link.label,
        category: s.link.category,
        relationType: s.link.relationType,
        economicMechanism: s.link.mechanism,
        windowReturnPct: s.candEvalRet,
        sameDayCorrelation: s.sameDay,
        driverLeadsBy1DayCorr: s.driverLeads,
        targetLeadsBy1DayCorr: s.targetLeads,
        leadLagNote: s.leadLagNote,
        pValue: s.pVal,
        fdrAdjustedPValue: fdrVal,
        statisticallySignificant: sig,
        alignedObservations: s.n,
        divergenceFlag: s.divergenceFlag,
      };
    });

    const byStrength = (a: CrossAssetSignal, b: CrossAssetSignal) =>
      Math.max(Math.abs(b.sameDayCorrelation), Math.abs(b.driverLeadsBy1DayCorr)) -
      Math.max(Math.abs(a.sameDayCorrelation), Math.abs(a.driverLeadsBy1DayCorr));

    const directDrivers = signals
      .filter((s) => s.relationType === "direct")
      .sort(byStrength);
    const indirectDrivers = signals
      .filter((s) => s.relationType === "indirect_second_order")
      .sort(byStrength);
    const discoveredStatisticalLinks = signals
      .filter((s) => s.statisticallySignificant && s.relationType === "indirect_second_order")
      .map((s) => ({ ...s, relationType: "discovered_statistical" as const }))
      .sort(byStrength);

    return {
      targetSymbol: params.target.resolvedSymbol,
      targetCategory,
      windowStart: evalStartBar.date,
      windowEnd: evalEndBar.date,
      targetWindowReturnPct: targetEvalReturnPct,
      scannedCandidatesCount: signals.length,
      directDrivers,
      indirectDrivers,
      discoveredStatisticalLinks,
      recommendedFredSeries: this.graph.getRecommendedFredSeries(
        params.target.requestedSymbol
      ),
      caveat:
        "Cross-asset correlation and 1-day lead/lag signals identify direct and indirect transmission channels statistically, not proven causation. Confirm catalysts with official filings, derivatives positioning, and primary releases.",
    };
  }
}
