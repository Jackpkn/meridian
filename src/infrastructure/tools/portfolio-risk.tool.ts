import type { ScopedTool } from "@/core/ports/agent";
import type { MarketPricePort } from "@/core/ports/market";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import {
  PortfolioRiskService,
  type StressScenarioInput,
} from "@/core/services/portfolio-risk.service";
import { SuitabilityService } from "@/core/services/suitability.service";

/**
 * Institutional Full-Portfolio Risk & Stress Test Tool (`run_portfolio_stress_test`):
 * Fetches live aligned daily returns across all non-cash holdings, estimates Ledoit-Wolf
 * shrinkage covariance (w^T Sigma_hat w), decomposes % risk contribution per holding,
 * computes 95% VaR/CVaR, and runs parameterized wealth stress scenarios (including income stop).
 */
export function createPortfolioRiskTool(params: {
  investorId: string;
  investors: InvestorRepositoryPort;
  suitability: SuitabilityService;
  pricePort: MarketPricePort;
  riskService?: PortfolioRiskService;
}): ScopedTool {
  const riskService = params.riskService ?? new PortfolioRiskService();

  return {
    name: "run_portfolio_stress_test",
    category: "quant",
    description:
      "Compute full-portfolio risk using Ledoit-Wolf shrinkage covariance (sqrt(w^T Sigma_hat w)), per-holding % risk contribution, diversification ratio, historical 95% VaR/CVaR, and multi-scenario wealth stress tests (-20% equity crash, liquidity margin wash, +100 bps rate shock, 6-month income stop, or custom shocks).",
    inputSchema: {
      type: "object",
      properties: {
        lookback_days: {
          type: "number",
          description: "Historical lookback days for covariance & VaR/CVaR estimation (default 120, max 365).",
        },
        custom_scenarios_json: {
          type: "string",
          description:
            "Optional JSON array of custom StressScenarioInput objects: [{ name, description, shocksByCategory: { equityPct, singleStockPct, commoditiesPct, cryptoPct, fixedIncomePct, cashPct }, incomeStopMonths }].",
        },
      },
      required: [],
    },
    async execute(args) {
      const profile = params.investors.findByIdOrSlug(params.investorId);
      if (!profile) {
        return { status: "error", message: `Investor '${params.investorId}' not found.` };
      }

      const lookbackDays = Math.min(365, Math.max(30, Number(args.lookback_days) || 120));
      let customScenarios: StressScenarioInput[] | undefined;
      if (
        typeof args.custom_scenarios_json === "string" &&
        args.custom_scenarios_json.trim()
      ) {
        try {
          const parsed = JSON.parse(args.custom_scenarios_json) as StressScenarioInput[];
          if (Array.isArray(parsed) && parsed.length > 0) customScenarios = parsed;
        } catch {
          // Use institutional default stress scenarios
        }
      }

      const marketHoldings = profile.portfolio.holdings.filter(
        (h) => h.symbol.toUpperCase() !== "CASH" && !/cash/i.test(h.assetClass)
      );

      const settled = await Promise.allSettled(
        marketHoldings.map(async (h) => ({
          symbol: h.symbol.toUpperCase(),
          win: await params.pricePort.fetchPriceWindow({
            symbol: h.symbol,
            lookbackDays,
          }),
        }))
      );

      const datedReturnsBySymbol: Record<
        string,
        Array<{ date: string; value: number }>
      > = {};
      const fetchWarnings: string[] = [];

      for (const r of settled) {
        if (r.status === "rejected") {
          fetchWarnings.push(
            r.reason instanceof Error ? r.reason.message : "Failed to fetch holding bars"
          );
          continue;
        }
        const { symbol, win } = r.value;
        const dated: Array<{ date: string; value: number }> = [];
        for (let i = 1; i < win.bars.length; i++) {
          const prev = win.bars[i - 1].close;
          const curr = win.bars[i].close;
          if (prev > 0) {
            dated.push({
              date: win.bars[i].date,
              value: Number((((curr - prev) / prev) * 100).toFixed(4)),
            });
          }
        }
        datedReturnsBySymbol[symbol] = dated;
      }

      const cashFlow = params.suitability.computeCashFlow(profile);
      const report = riskService.analyzePortfolioRisk({
        profile,
        cashFlow,
        datedReturnsBySymbol,
        customScenarios,
      });

      return {
        ...report,
        fetchWarnings,
      };
    },
  };
}
