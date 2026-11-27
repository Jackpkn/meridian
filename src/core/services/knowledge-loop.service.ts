import type {
  KnowledgeLoopEvaluation,
  ResearchDecision,
} from "../domain/knowledge-loop";
import type { DecisionLedgerPort } from "../ports/knowledge-loop";
import type { MarketPricePort } from "../ports/market";

/**
 * Closed Knowledge Loop Service:
 * Research -> Analysis -> Recommendation -> Actual Market Outcome -> Calibration & Driver Post-Mortem.
 * Computes realized returns, directional hit rate, and Brier calibration scores (p - o)^2.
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
    const record: ResearchDecision = {
      ...input,
      decisionId: `dec_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      createdAt: new Date().toISOString(),
      outcomeStatus: "open",
      evaluatedAt: null,
      realizedPrice: null,
      realizedReturnPct: null,
      brierScore: null,
      userFeedback: null,
    };
    this.ledger.saveDecision(record);
    return record;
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

  async evaluateOutcomes(params: {
    investorId: string;
    investorName: string;
    overridePrices?: Record<string, number>;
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
      const outcomeHit =
        dec.expectedDirection === "up"
          ? realizedReturnPct > 0.5
          : dec.expectedDirection === "down"
            ? realizedReturnPct < -0.5
            : Math.abs(realizedReturnPct) <= 3.0;

      const brierScore = Number(((dec.confidence - (outcomeHit ? 1 : 0)) ** 2).toFixed(4));
      const evaluated: ResearchDecision = {
        ...dec,
        outcomeStatus: outcomeHit ? "correct" : "incorrect",
        evaluatedAt: new Date().toISOString(),
        realizedPrice: Number(currentPrice.toFixed(4)),
        realizedReturnPct,
        brierScore,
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

    const whatWorked = hits
      .flatMap((d) => d.keyDrivers.map((dr) => `${d.symbol}: ${dr} (${d.realizedReturnPct}%)`))
      .slice(0, 6);
    const whatFailed = evaluated
      .filter((d) => d.outcomeStatus === "incorrect")
      .flatMap((d) => d.keyDrivers.map((dr) => `${d.symbol}: ${dr} (realized ${d.realizedReturnPct}%)`))
      .slice(0, 6);

    const calibrationAssessment =
      meanBrier === null
        ? "No evaluated decisions yet — log theses with entry prices to begin calibration tracking."
        : meanBrier <= 0.18
          ? `Well-calibrated (mean Brier ${meanBrier}, hit rate ${hitRatePct}%).`
          : meanBrier <= 0.25
            ? `Moderate calibration (mean Brier ${meanBrier}, hit rate ${hitRatePct}%) — review driver weights.`
            : `Overconfident or miscalibrated (mean Brier ${meanBrier}, hit rate ${hitRatePct}%) — propose controlled skills.md/weight recalibration via approval gate.`;

    return {
      investorName: params.investorName,
      totalDecisions: updatedList.length,
      evaluatedCount: evaluated.length,
      directionalHitRatePct: hitRatePct,
      meanBrierScore: meanBrier,
      calibrationAssessment,
      whatWorked,
      whatFailed,
      decisions: updatedList,
    };
  }
}
