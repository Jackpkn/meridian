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
      "Run Meridian's 5-Gate Sequential Recommendation Engine (Data Quality & Profile Freshness -> Investment Quality -> Investor Suitability -> Portfolio Impact & ETF/Fund Look-Through -> Opportunity/Timing), Jurisdiction-Specific Tax/Wash-Sale Cost Model, Alternative Opportunity-Cost Comparator (Cash/SGOV, High-APR Debt Paydown, Broad ETF, Overweight Trim), and Constrained Risk-Budget Position Sizing.",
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
            "JSON object mapping any factor name to a 0-100 score, e.g. {\"fundamentals\":85,\"valuation\":55,\"quality\":88,\"momentum\":60,\"event\":70,\"portfolio_fit\":65,\"risk_adjusted\":72}.",
        },
        custom_weights_json: {
          type: "string",
          description:
            "Optional JSON object mapping factor names to custom weights (auto-normalized to sum to 1.0).",
        },
        estimated_downside_loss_pct: {
          type: "number",
          description:
            "Optional estimated downside stress loss % for position sizing (e.g. 25 for a 25% drawdown scenario).",
        },
        max_portfolio_loss_pct: {
          type: "number",
          description:
            "Optional max acceptable single-position loss as % of total portfolio (defaults by investor risk profile).",
        },
        action: {
          type: "string",
          enum: ["buy", "sell", "rebalance"],
          description:
            "Trade direction for Layer 9 tax, STCG/LTCG cost-basis drag, and 30-day wash-sale checks (default: 'buy').",
        },
        expense_ratio_bps: {
          type: "number",
          description:
            "Optional annual ETF/fund expense ratio in basis points (e.g. 9 for 0.09%).",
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

      const rawAction = typeof args.action === "string" ? args.action : undefined;
      const action =
        rawAction === "buy" || rawAction === "sell" || rawAction === "rebalance"
          ? rawAction
          : undefined;

      return scoringService.evaluate({
        profile,
        symbol: String(args.symbol || "UNSPECIFIED"),
        proposedAmountUsd: Math.max(0, Number(args.proposed_amount_usd) || 0),
        assetClass: typeof args.asset_class === "string" ? args.asset_class : undefined,
        factorScores,
        customWeights,
        estimatedDownsideLossPct:
          typeof args.estimated_downside_loss_pct === "number"
            ? args.estimated_downside_loss_pct
            : undefined,
        maxPortfolioLossPct:
          typeof args.max_portfolio_loss_pct === "number"
            ? args.max_portfolio_loss_pct
            : undefined,
        action,
        expenseRatioBps:
          typeof args.expense_ratio_bps === "number"
            ? args.expense_ratio_bps
            : undefined,
      });
    },
  };
}
