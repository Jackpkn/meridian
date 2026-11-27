import type { ScopedTool } from "@/core/ports/agent";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import { SuitabilityService } from "@/core/services/suitability.service";

export function createInvestorProfileTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  suitability: SuitabilityService
): ScopedTool {
  const profile = investors.findByIdOrSlug(investorId);
  const name = profile?.displayName ?? investorId;

  return {
    name: "investor_financial_picture",
    category: "portfolio",
    description: `Inspect ${name}'s structured financial picture (holdings, cash-flow capacity, emergency runway, liabilities, caps, and exclusions), run an allocation suitability check, or compute exact dollar portfolio impact of a market move.`,
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "get_full_profile",
            "get_cashflow_capacity",
            "check_allocation_suitability",
            "evaluate_market_impact",
          ],
          description: "Investor intelligence operation to execute.",
        },
        symbol: {
          type: "string",
          description: "Asset symbol (e.g. GOLD, GLD, IAU, NVDA, BTC).",
        },
        asset_class: {
          type: "string",
          description: "Optional asset class (e.g. Commodities, Single Stock, Digital Assets).",
        },
        proposed_amount_usd: {
          type: "number",
          description: "Candidate USD allocation to test against liquidity and caps.",
        },
        move_pct: {
          type: "number",
          description:
            "Asset move percentage (e.g. -8 for an 8% drop) for evaluate_market_impact.",
        },
      },
      required: ["action"],
    },
    async execute(args) {
      const fresh = investors.findByIdOrSlug(investorId);
      if (!fresh) {
        return { status: "error", message: `Investor '${investorId}' not found.` };
      }
      const action = String(args.action || "get_full_profile");

      if (action === "get_cashflow_capacity") {
        return {
          investor: fresh.displayName,
          asOf: fresh.asOf,
          cashFlow: suitability.computeCashFlow(fresh),
          liabilities: fresh.liabilities,
        };
      }

      if (action === "evaluate_market_impact") {
        return suitability.evaluateMarketImpact(fresh, {
          symbol: String(args.symbol || "GLD"),
          movePct: Number(args.move_pct) || 0,
        });
      }

      if (action === "check_allocation_suitability") {
        return suitability.evaluateAllocation(fresh, {
          symbol: String(args.symbol || "UNSPECIFIED"),
          assetClass:
            typeof args.asset_class === "string" ? args.asset_class : undefined,
          proposedAmountUsd: Math.max(0, Number(args.proposed_amount_usd) || 0),
        });
      }

      return {
        profile: fresh,
        cashFlow: suitability.computeCashFlow(fresh),
      };
    },
  };
}
