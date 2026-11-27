import type { MarketMoveWindow } from "@/core/domain/market";
import type { ScopedTool } from "@/core/ports/agent";
import type { MarketPricePort } from "@/core/ports/market";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import { UniverseScreenerService } from "@/core/services/universe-screener.service";

/**
 * Mandate-Filtered Multi-Asset Opportunity Screener Tool (`screen_investment_universe`):
 * Proactively discovers suitable stocks, ETFs, Treasuries/TIPS, commodities, or digital assets
 * tailored to the active investor's exclusions, caps, look-through exposure, and goal horizon.
 */
export function createUniverseScreenerTool(params: {
  investorId: string;
  investors: InvestorRepositoryPort;
  pricePort: MarketPricePort;
  screener?: UniverseScreenerService;
}): ScopedTool {
  const screener = params.screener ?? new UniverseScreenerService();

  return {
    name: "screen_investment_universe",
    category: "portfolio",
    description:
      "Proactively screen a curated multi-asset institutional universe (Treasuries, TIPS, Munis, Broad/Dividend/Sector/Intl ETFs, Mega-Cap Equities, Gold, Crypto) strictly filtered by this investor's exclusions, caps, look-through overlap, and horizon — with live 30-day market pricing on top candidates.",
    inputSchema: {
      type: "object",
      properties: {
        objective: {
          type: "string",
          enum: [
            "all",
            "income",
            "inflation_hedge",
            "core_equity",
            "growth_equity",
            "defensive_hedge",
            "digital_asset",
          ],
          description: "Optional portfolio role filter (default: 'all').",
        },
        max_results: {
          type: "number",
          description: "Maximum top candidates to return (default: 6).",
        },
      },
      required: [],
    },
    async execute(args) {
      const profile = params.investors.findByIdOrSlug(params.investorId);
      if (!profile) {
        return { status: "error", message: `Investor '${params.investorId}' not found.` };
      }

      const rawObj = typeof args.objective === "string" ? args.objective : "all";
      const objective = (
        [
          "all",
          "income",
          "inflation_hedge",
          "core_equity",
          "growth_equity",
          "defensive_hedge",
          "digital_asset",
        ].includes(rawObj)
          ? rawObj
          : "all"
      ) as Parameters<UniverseScreenerService["screen"]>[0]["objective"];

      const maxResults = Math.min(10, Math.max(3, Number(args.max_results) || 6));

      // First pass: filter strictly by mandate so we only fetch live quotes for eligible candidates
      const preliminary = screener.screen({ profile, objective, maxResults: 8 });
      const liveWindows: Record<string, MarketMoveWindow> = {};

      const settled = await Promise.allSettled(
        preliminary.topCandidates.map(async (c) => ({
          sym: c.symbol,
          win: await params.pricePort.fetchPriceWindow({
            symbol: c.symbol,
            lookbackDays: 30,
          }),
        }))
      );
      for (const r of settled) {
        if (r.status === "fulfilled") {
          liveWindows[r.value.sym] = r.value.win;
        }
      }

      return screener.screen({
        profile,
        objective,
        liveWindows,
        maxResults,
      });
    },
  };
}
