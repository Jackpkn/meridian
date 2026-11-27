import type { DecisionScoreCard, ScoringWeights } from "../domain/decision";
import type { InvestorProfile } from "../domain/investor";
import { SuitabilityService } from "./suitability.service";

export const BASELINE_SCORING_WEIGHTS: ScoringWeights = {
  fundamentals: 0.3,
  valuation: 0.25,
  quantitative: 0.2,
  macro: 0.15,
  event: 0.1,
};

/**
 * Transparent, non-hardcoded Decision Scoring & Investor Constraint Gate:
 * - Accepts ANY dynamic factor scores & custom weights (automatically re-normalizing
 *   when asset-specific factors like corporate fundamentals are omitted for Gold/FX/Crypto).
 * - Applies deterministic Investor Suitability & Mandate Constraints AFTER research scoring:
 *   a 95/100 research score still becomes "Avoid" or "No Action" if constraints are violated.
 */
export class DecisionScoringService {
  constructor(private readonly suitability = new SuitabilityService()) {}

  evaluate(params: {
    profile: InvestorProfile;
    symbol: string;
    proposedAmountUsd: number;
    factorScores: Record<string, number>; // each 0..100
    customWeights?: Record<string, number>;
    assetClass?: string;
  }): DecisionScoreCard {
    const cleanScores: Record<string, number> = {};
    for (const [key, val] of Object.entries(params.factorScores)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        cleanScores[key] = Math.max(0, Math.min(100, val));
      }
    }

    const activeKeys = Object.keys(cleanScores);
    const baseline = BASELINE_SCORING_WEIGHTS as Record<string, number>;

    // Compute raw weights strictly for supplied factors, then normalize to 1.0
    const rawWeights: Record<string, number> = {};
    let totalWeight = 0;
    for (const key of activeKeys) {
      const w =
        params.customWeights?.[key] !== undefined
          ? Math.max(0, params.customWeights[key])
          : baseline[key] ?? 1 / Math.max(1, activeKeys.length);
      rawWeights[key] = w;
      totalWeight += w;
    }

    const effectiveWeights: Record<string, number> = {};
    let weightedScore = 0;
    for (const key of activeKeys) {
      const norm = totalWeight > 0 ? rawWeights[key] / totalWeight : 1 / Math.max(1, activeKeys.length);
      effectiveWeights[key] = Number(norm.toFixed(4));
      weightedScore += cleanScores[key] * norm;
    }

    const compositeResearchScore = Number(weightedScore.toFixed(1));
    const researchSignal: DecisionScoreCard["researchSignal"] =
      compositeResearchScore >= 75
        ? "Strong"
        : compositeResearchScore >= 60
          ? "Constructive"
          : compositeResearchScore >= 45
            ? "Neutral"
            : "Weak";

    const suitability = this.suitability.evaluateAllocation(params.profile, {
      symbol: params.symbol,
      assetClass: params.assetClass,
      proposedAmountUsd: params.proposedAmountUsd,
    });

    let finalDecision: DecisionScoreCard["finalDecision"] = "No Action";
    let overrideReason: string | null = null;

    if (suitability.recommendedAction === "Avoid") {
      finalDecision = "Avoid";
      overrideReason = `Research signal (${compositeResearchScore}/100) overridden by investor hard exclusion.`;
    } else if (!suitability.suitable) {
      finalDecision = "No Action";
      overrideReason = `Research signal (${compositeResearchScore}/100) blocked by portfolio concentration or emergency runway constraint.`;
    } else if (compositeResearchScore >= 65) {
      finalDecision = "Consider";
    } else if (compositeResearchScore >= 45) {
      finalDecision = "Hold / Monitor";
    } else {
      finalDecision = "Avoid";
    }

    return {
      investorName: params.profile.displayName,
      symbol: suitability.symbol,
      proposedAmountUsd: params.proposedAmountUsd,
      factorScores: cleanScores,
      effectiveWeights,
      compositeResearchScore,
      researchSignal,
      finalDecision,
      overrideReason,
      suitabilityFlags: suitability.warnings,
      postTradeRunwayMonths: suitability.postTradeRunwayMonths,
      projectedWeightPct: suitability.projectedWeightPct,
      calibrationNote:
        "Factor weights are dynamically normalized over supplied signals and can be calibrated per investor or from Knowledge Loop outcomes.",
    };
  }
}
