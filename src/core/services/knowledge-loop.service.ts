import type {
  KnowledgeLoopEvaluation,
  ProcessOutcomeQuadrant,
  ProcessVsOutcomeSummary,
  ResearchDecision,
} from "../domain/knowledge-loop";
import type { DecisionLedgerPort } from "../ports/knowledge-loop";
import type { MarketPricePort } from "../ports/market";

const LOW_VOL_TREASURY_SYMBOLS = new Set([
  "SGOV",
  "SHV",
  "BIL",
  "USFR",
  "TFLO",
  "VBIL",
]);

function inferBenchmarkSymbol(symbol: string): string {
  const s = symbol.toUpperCase();
  if (["BTC", "ETH", "SOL"].includes(s)) return "BTC";
  if (["GLD", "IAU", "SLV"].includes(s)) return "GLD";
  if (LOW_VOL_TREASURY_SYMBOLS.has(s) || ["SCHP", "VTEB", "TLT"].includes(s)) {
    return "SGOV";
  }
  return "SPY";
}

function isDirectionalOutcomeHit(
  symbol: string,
  expectedDirection: ResearchDecision["expectedDirection"],
  realizedReturnPct: number
): boolean {
  const threshold = LOW_VOL_TREASURY_SYMBOLS.has(symbol.toUpperCase()) ? 0.1 : 0.5;
  if (expectedDirection === "up") return realizedReturnPct >= threshold;
  if (expectedDirection === "down") return realizedReturnPct <= -threshold;
  return Math.abs(realizedReturnPct) <= 3.0;
}

/**
 * Evaluates independent Research Process Quality (0..100) strictly from thesis rigor
 * at decision time (completely independent of subsequent market luck):
 * - Substantive falsifiable thesis
 * - Explicit invalidation trigger
 * - Verifiable multi-driver mechanism
 * - Primary evidence lineage backing
 * - Non-extreme calibrated confidence (penalizes 0.99 overconfidence without evidence)
 */
export function scoreThesisProcessQuality(dec: ResearchDecision): number {
  let score = 20;
  if (dec.thesis.trim().length >= 40) score += 20;
  else if (dec.thesis.trim().length >= 15) score += 10;

  const inv = dec.invalidationCondition.trim();
  if (inv.length >= 15 && /\d|%|\$|bps|below|above|breach|miss|cut|hike/i.test(inv)) {
    score += 25;
  } else if (inv.length >= 10) {
    score += 12;
  }

  if (dec.keyDrivers.length >= 2) score += 20;
  else if (dec.keyDrivers.length === 1) score += 10;

  if ((dec.evidenceLineageIds?.length ?? 0) >= 1) score += 15;
  if (dec.confidence >= 0.95 && (dec.evidenceLineageIds?.length ?? 0) === 0) {
    score -= 20; // Penalize unsubstantiated overconfidence
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function classifyQuadrant(
  processScore: number,
  outcomeGood: boolean
): ProcessOutcomeQuadrant {
  const goodProcess = processScore >= 65;
  if (goodProcess && outcomeGood) return "good_process_good_outcome";
  if (goodProcess && !outcomeGood) return "good_process_bad_luck";
  if (!goodProcess && outcomeGood) return "bad_process_lucky_outcome";
  return "bad_process_bad_outcome";
}

/**
 * Closed Knowledge Loop Service (Separating Thesis Process Quality from Outcome Luck):
 * Research -> Thesis + Invalidation -> Point-in-Time Snapshot -> Benchmark-Relative Evaluation
 * -> 2x2 Process vs. Outcome Matrix + Brier Calibration.
 */
export class KnowledgeLoopService {
  constructor(
    private readonly ledger: DecisionLedgerPort,
    private readonly pricePort: MarketPricePort
  ) {}

  logDecision(
    input: Omit<
      ResearchDecision,
      | "decisionId"
      | "createdAt"
      | "outcomeStatus"
      | "evaluatedAt"
      | "realizedPrice"
      | "realizedReturnPct"
      | "brierScore"
      | "userFeedback"
    >
  ): ResearchDecision {
    const now = new Date();
    const reviewDue = new Date(
      now.getTime() + Math.max(1, input.horizonDays) * 24 * 3600 * 1000
    );
    const draft: ResearchDecision = {
      ...input,
      decisionId: `dec_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      createdAt: now.toISOString(),
      outcomeStatus: "open",
      evaluatedAt: null,
      realizedPrice: null,
      realizedReturnPct: null,
      brierScore: null,
      userFeedback: null,
      benchmarkSymbol: input.benchmarkSymbol ?? inferBenchmarkSymbol(input.symbol),
      reviewDueAt: reviewDue.toISOString().slice(0, 10),
      invalidationStatus: "intact",
    };
    draft.processQualityScore = scoreThesisProcessQuality(draft);
    this.ledger.saveDecision(draft);
    return draft;
  }

  recordFeedback(params: {
    investorId: string;
    decisionId: string;
    feedback: string;
  }): ResearchDecision {
    const existing = this.ledger.getDecision(params.investorId, params.decisionId);
    if (!existing) {
      throw new Error(`Decision '${params.decisionId}' not found.`);
    }
    const updated: ResearchDecision = {
      ...existing,
      userFeedback: params.feedback.trim(),
    };
    this.ledger.saveDecision(updated);
    return updated;
  }

  /**
   * Point-in-Time (PIT) Historical Reconstruction:
   * Evaluates past decisions strictly using market prices observed on or before `asOfDateIso`
   * (never peeking at future bars beyond the evaluation horizon), returning exact process-vs-outcome
   * metrics free of look-ahead bias.
   */
  reconstructPointInTime(params: {
    decisions: ResearchDecision[];
    asOfDateIso: string;
    historicalPricesBySymbol: Record<string, Array<{ date: string; close: number }>>;
  }): {
    asOfDate: string;
    visibleDecisionCount: number;
    evaluated: ResearchDecision[];
    processVsOutcome: ProcessVsOutcomeSummary;
  } {
    const asOfMs = Date.parse(params.asOfDateIso);
    const visible = params.decisions.filter((d) => Date.parse(d.createdAt) <= asOfMs);
    const evaluated: ResearchDecision[] = [];

    const priceAtOrBefore = (symbol: string, cutoffIso: string): number | null => {
      const series = params.historicalPricesBySymbol[symbol.toUpperCase()] ?? [];
      const eligible = series
        .filter((bar) => bar.date <= cutoffIso.slice(0, 10))
        .sort((a, b) => a.date.localeCompare(b.date));
      return eligible.length > 0 ? eligible[eligible.length - 1].close : null;
    };

    for (const dec of visible) {
      const sym = dec.symbol.toUpperCase();
      const evalPrice = priceAtOrBefore(sym, params.asOfDateIso);
      if (evalPrice === null) continue;

      const realizedReturnPct = Number(
        (((evalPrice - dec.entryPrice) / Math.max(1e-9, dec.entryPrice)) * 100).toFixed(2)
      );
      const benchSym = dec.benchmarkSymbol ?? inferBenchmarkSymbol(sym);
      const benchStart = priceAtOrBefore(benchSym, dec.createdAt);
      const benchEnd = priceAtOrBefore(benchSym, params.asOfDateIso);
      const benchmarkReturnPct =
        benchStart && benchEnd && benchStart > 0
          ? Number((((benchEnd - benchStart) / benchStart) * 100).toFixed(2))
          : null;
      const excessReturnPct =
        benchmarkReturnPct !== null
          ? Number((realizedReturnPct - benchmarkReturnPct).toFixed(2))
          : null;

      const outcomeHit = isDirectionalOutcomeHit(
        sym,
        dec.expectedDirection,
        realizedReturnPct
      );
      const brierScore = Number(((dec.confidence - (outcomeHit ? 1 : 0)) ** 2).toFixed(4));
      const processQualityScore = dec.processQualityScore ?? scoreThesisProcessQuality(dec);
      const quadrant = classifyQuadrant(processQualityScore, outcomeHit);

      evaluated.push({
        ...dec,
        outcomeStatus: outcomeHit ? "correct" : "incorrect",
        evaluatedAt: params.asOfDateIso,
        realizedPrice: Number(evalPrice.toFixed(4)),
        realizedReturnPct,
        benchmarkSymbol: benchSym,
        benchmarkReturnPct,
        excessReturnPct,
        brierScore,
        processQualityScore,
        quadrant,
      });
    }

    return {
      asOfDate: params.asOfDateIso,
      visibleDecisionCount: visible.length,
      evaluated,
      processVsOutcome: this.summarizeProcessVsOutcome(evaluated),
    };
  }

  private summarizeProcessVsOutcome(decisions: ResearchDecision[]): ProcessVsOutcomeSummary {
    const withProcess = decisions.filter(
      (d) => typeof d.processQualityScore === "number"
    );
    const meanProcessQualityScore =
      withProcess.length > 0
        ? Number(
            (
              withProcess.reduce((s, d) => s + (d.processQualityScore ?? 0), 0) /
              withProcess.length
            ).toFixed(1)
          )
        : null;

    return {
      meanProcessQualityScore,
      goodProcessGoodOutcome: decisions.filter(
        (d) => d.quadrant === "good_process_good_outcome"
      ).length,
      goodProcessBadLuck: decisions.filter(
        (d) => d.quadrant === "good_process_bad_luck"
      ).length,
      badProcessLuckyOutcome: decisions.filter(
        (d) => d.quadrant === "bad_process_lucky_outcome"
      ).length,
      badProcessBadOutcome: decisions.filter(
        (d) => d.quadrant === "bad_process_bad_outcome"
      ).length,
    };
  }

  async evaluateOutcomes(params: {
    investorId: string;
    investorName: string;
    overridePrices?: Record<string, number>;
    overrideBenchmarkReturnsPct?: Record<string, number>;
  }): Promise<KnowledgeLoopEvaluation> {
    const decisions = this.ledger.listDecisions(params.investorId);
    const updatedList: ResearchDecision[] = [];

    const priceCache = new Map<string, number>();
    for (const [k, v] of Object.entries(params.overridePrices ?? {})) {
      priceCache.set(k.toUpperCase(), v);
    }

    for (const dec of decisions) {
      const sym = dec.symbol.toUpperCase();
      let currentPrice = priceCache.get(sym);
      if (currentPrice === undefined) {
        try {
          const win = await this.pricePort.fetchPriceWindow({
            symbol: sym,
            lookbackDays: 7,
          });
          currentPrice = win.endClose;
          priceCache.set(sym, currentPrice);
        } catch {
          updatedList.push(dec);
          continue;
        }
      }

      const realizedReturnPct = Number(
        (((currentPrice - dec.entryPrice) / Math.max(1e-9, dec.entryPrice)) * 100).toFixed(2)
      );
      const benchSym = dec.benchmarkSymbol ?? inferBenchmarkSymbol(sym);
      const benchmarkReturnPct =
        params.overrideBenchmarkReturnsPct?.[benchSym] ??
        dec.benchmarkReturnPct ??
        null;
      const excessReturnPct =
        benchmarkReturnPct !== null
          ? Number((realizedReturnPct - benchmarkReturnPct).toFixed(2))
          : null;

      const outcomeHit = isDirectionalOutcomeHit(
        sym,
        dec.expectedDirection,
        realizedReturnPct
      );

      const brierScore = Number(((dec.confidence - (outcomeHit ? 1 : 0)) ** 2).toFixed(4));
      const processQualityScore = dec.processQualityScore ?? scoreThesisProcessQuality(dec);
      const quadrant = classifyQuadrant(processQualityScore, outcomeHit);

      const ageDays = (Date.now() - Date.parse(dec.createdAt)) / (24 * 3600 * 1000);
      const invalidationStatus: ResearchDecision["invalidationStatus"] =
        !outcomeHit && Math.abs(realizedReturnPct) >= 10
          ? "tripped"
          : ageDays >= dec.horizonDays
            ? "review_due"
            : "intact";

      const evaluated: ResearchDecision = {
        ...dec,
        outcomeStatus: outcomeHit ? "correct" : "incorrect",
        evaluatedAt: new Date().toISOString(),
        realizedPrice: Number(currentPrice.toFixed(4)),
        realizedReturnPct,
        benchmarkSymbol: benchSym,
        benchmarkReturnPct,
        excessReturnPct,
        brierScore,
        processQualityScore,
        quadrant,
        invalidationStatus,
      };
      this.ledger.saveDecision(evaluated);
      updatedList.push(evaluated);
    }

    const evaluated = updatedList.filter((d) => d.brierScore !== null);
    const hits = evaluated.filter((d) => d.outcomeStatus === "correct");
    const hitRatePct =
      evaluated.length > 0
        ? Number(((hits.length / evaluated.length) * 100).toFixed(1))
        : 0;
    const meanBrier =
      evaluated.length > 0
        ? Number(
            (
              evaluated.reduce((s, d) => s + (d.brierScore ?? 0), 0) /
              evaluated.length
            ).toFixed(4)
          )
        : null;
    const processVsOutcome = this.summarizeProcessVsOutcome(evaluated);

    const whatWorked = hits
      .filter((d) => (d.processQualityScore ?? 0) >= 65)
      .flatMap((d) => d.keyDrivers.map((dr) => `${d.symbol}: ${dr} (${d.realizedReturnPct}%)`))
      .slice(0, 6);
    const whatFailed = evaluated
      .filter(
        (d) =>
          d.outcomeStatus === "incorrect" ||
          d.quadrant === "bad_process_lucky_outcome"
      )
      .flatMap((d) =>
        d.keyDrivers.map(
          (dr) =>
            `${d.symbol}: ${dr} (${d.quadrant === "bad_process_lucky_outcome" ? "LUCKY OUTCOME / WEAK PROCESS" : `realized ${d.realizedReturnPct}%`})`
        )
      )
      .slice(0, 6);

    const luckySuffix =
      processVsOutcome.badProcessLuckyOutcome > 0
        ? ` Caution: ${processVsOutcome.badProcessLuckyOutcome} winning call(s) had weak research process (lucky outcome — do not reinforce).`
        : "";

    const calibrationAssessment =
      meanBrier === null
        ? "No evaluated decisions yet — log theses with entry prices to begin calibration tracking."
        : meanBrier <= 0.18
          ? `Well-calibrated (mean Brier ${meanBrier}, hit rate ${hitRatePct}%, process quality ${processVsOutcome.meanProcessQualityScore ?? "n/a"}/100).${luckySuffix}`
          : meanBrier <= 0.25
            ? `Moderate calibration (mean Brier ${meanBrier}, hit rate ${hitRatePct}%, process quality ${processVsOutcome.meanProcessQualityScore ?? "n/a"}/100) — review driver weights.${luckySuffix}`
            : `Overconfident or miscalibrated (mean Brier ${meanBrier}, hit rate ${hitRatePct}%) — propose controlled skills.md/weight recalibration via approval gate.${luckySuffix}`;

    return {
      investorName: params.investorName,
      totalDecisions: updatedList.length,
      evaluatedCount: evaluated.length,
      directionalHitRatePct: hitRatePct,
      meanBrierScore: meanBrier,
      processVsOutcome,
      calibrationAssessment,
      whatWorked,
      whatFailed,
      decisions: updatedList,
    };
  }
}
