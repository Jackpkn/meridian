import type { ScopedTool } from "@/core/ports/agent";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import {
  LookThroughExposureService,
  type EtfConstituentWeight,
} from "@/core/services/lookthrough-exposure.service";
import { SuitabilityService } from "@/core/services/suitability.service";
import { LiveEtfHoldingsAdapter } from "@/infrastructure/market/live-etf-holdings.adapter";

/**
 * Institutional ETF Look-Through Concentration & Risk Capacity Tool (`analyze_portfolio_lookthrough`):
 * Dynamically fetches live ETF top holdings via Yahoo Finance (with graceful Form N-PORT fallback),
 * uncovers hidden single-issuer and sector overlaps across direct shares + ETFs (e.g. NVDA + QQQM),
 * separates psychological Risk Tolerance from objective Financial Risk Capacity, and maps liquidity tiers.
 */
export function createLookThroughExposureTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  suitability: SuitabilityService,
  lookThrough = new LookThroughExposureService(),
  liveEtfAdapter = new LiveEtfHoldingsAdapter()
): ScopedTool {
  return {
    name: "analyze_portfolio_lookthrough",
    category: "portfolio",
    description:
      "Compute true ETF look-through single-issuer & sector concentration (auto-fetching live ETF constituents for any ETF held, with SEC Form N-PORT fallback), liquidity tiers, and objective Financial Risk Capacity vs. stated Risk Tolerance.",
    inputSchema: {
      type: "object",
      properties: {
        fetch_live_constituents: {
          type: "boolean",
          description:
            "When true (default), dynamically queries live ETF top-10 constituent weights before falling back to Form N-PORT reference weights.",
        },
        etf_constituents_override_json: {
          type: "string",
          description:
            "Optional JSON map of custom ETF constituent weights (e.g. { \"SMH\": [{ \"symbol\": \"NVDA\", \"name\": \"NVIDIA\", \"sector\": \"Semiconductors & AI\", \"weightPct\": 20.5 }] }).",
        },
      },
      required: [],
    },
    async execute(args) {
      const profile = investors.findByIdOrSlug(investorId);
      if (!profile) {
        return { status: "error", message: `Investor '${investorId}' not found.` };
      }

      const shouldFetchLive = args.fetch_live_constituents !== false;
      let mergedOverride: Record<string, EtfConstituentWeight[]> = {};
      let liveEtfConstituentsResolved: string[] = [];

      if (shouldFetchLive) {
        try {
          const symbols = profile.portfolio.holdings
            .filter((h) => !/single|cash|crypto|digital/i.test(h.assetClass))
            .map((h) => h.symbol);
          const live = await liveEtfAdapter.fetchForHoldings(symbols);
          mergedOverride = { ...live.map };
          liveEtfConstituentsResolved = live.liveResolvedSymbols;
        } catch {
          // Gracefully degrade to reference Form N-PORT catalog
        }
      }

      if (
        typeof args.etf_constituents_override_json === "string" &&
        args.etf_constituents_override_json.trim()
      ) {
        try {
          const manual = JSON.parse(args.etf_constituents_override_json) as Record<
            string,
            EtfConstituentWeight[]
          >;
          mergedOverride = { ...mergedOverride, ...manual };
        } catch {
          // Keep live / Form N-PORT weights
        }
      }

      const cashFlow = suitability.computeCashFlow(profile);
      const report = lookThrough.analyze(
        profile,
        cashFlow,
        Object.keys(mergedOverride).length > 0 ? mergedOverride : undefined
      );
      return {
        ...report,
        liveEtfConstituentsResolved,
      };
    },
  };
}
