import type { ScopedTool } from "@/core/ports/agent";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import { DecisionScoringService } from "@/core/services/decision-scoring.service";

/**
 * Configurable Decision Scoring & Constraint Gate Tool (`score_investment_decision`):
 * Computes weighted research score over ANY factor dictionary & custom weights,
 * then enforces investor-specific hard exclusions, concentration caps, and cash runway.
 */
export function createDecisionScoringTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  scoringService: DecisionScoringService
): ScopedTool {
  return {
    name: "score_investment_decision",
    category: "portfolio",
    description:
      "Compute a transparent weighted research score over any custom factor scores (0-100) and custom weights (never hardcoded — pass any dimensions relevant to the asset, e.g. fundamentals, valuation, quantitative, macro, event, positioning, carry), then apply the active investor's hard exclusions, concentration caps, and emergency runway gate.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Instrument symbol (e.g. NVDA, GLD, BTC, USDJPY, TLT).",
        },
        proposed_amount_usd: {
          type: "number",
          description: "Proposed allocation in USD.",
        },
        asset_class: {
          type: "string",
          description: "Optional asset class override.",
        },
        factor_scores_json: {
          type: "string",
          description:
            "JSON object mapping any factor name to a 0-100 score, e.g. {\"fundamentals\":85,\"valuation\":55,\"quantitative\":70,\"macro\":60,\"event\":40}.",
        },
        custom_weights_json: {
          type: "string",
          description:
            "Optional JSON object mapping factor names to custom weights (auto-normalized to sum to 1.0).",
        },
      },
      required: ["symbol", "proposed_amount_usd", "factor_scores_json"],
    },
    async execute(args) {
      const profile = investors.findByIdOrSlug(investorId);
      if (!profile) {
        return { status: "error", message: `Investor '${investorId}' not found.` };
      }
      let factorScores: Record<string, number> = {};
      let customWeights: Record<string, number> | undefined;
      try {
        factorScores = JSON.parse(String(args.factor_scores_json || "{}")) as Record<
          string,
          number
        >;
      } catch {
        return { status: "error", message: "factor_scores_json must be valid JSON." };
      }
      if (typeof args.custom_weights_json === "string" && args.custom_weights_json.trim()) {
        try {
          customWeights = JSON.parse(args.custom_weights_json) as Record<string, number>;
        } catch {
          return { status: "error", message: "custom_weights_json must be valid JSON." };
        }
      }

      return scoringService.evaluate({
        profile,
        symbol: String(args.symbol || "UNSPECIFIED"),
        proposedAmountUsd: Math.max(0, Number(args.proposed_amount_usd) || 0),
        assetClass: typeof args.asset_class === "string" ? args.asset_class : undefined,
        factorScores,
        customWeights,
      });
    },
  };
}
