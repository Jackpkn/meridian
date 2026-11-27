import type { ScopedTool } from "@/core/ports/agent";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import {
  LookThroughExposureService,
  type EtfConstituentWeight,
} from "@/core/services/lookthrough-exposure.service";
import { SuitabilityService } from "@/core/services/suitability.service";

/**
 * Institutional ETF Look-Through Concentration & Risk Capacity Tool (`analyze_portfolio_lookthrough`):
 * Uncovers hidden single-issuer and sector overlaps across direct shares + ETFs (e.g. NVDA + QQQM),
 * separates psychological Risk Tolerance from objective Financial Risk Capacity, and maps liquidity tiers.
 */
export function createLookThroughExposureTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  suitability: SuitabilityService,
  lookThrough = new LookThroughExposureService()
): ScopedTool {
  return {
    name: "analyze_portfolio_lookthrough",
    category: "portfolio",
    description:
      "Compute true ETF look-through single-issuer & sector concentration (revealing hidden exposure across direct holdings + ETFs like QQQM/SPY/SMH), liquidity tiers, and objective Financial Risk Capacity vs. stated Risk Tolerance.",
    inputSchema: {
      type: "object",
      properties: {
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

      let override: Record<string, EtfConstituentWeight[]> | undefined;
      if (
        typeof args.etf_constituents_override_json === "string" &&
        args.etf_constituents_override_json.trim()
      ) {
        try {
          override = JSON.parse(args.etf_constituents_override_json) as Record<
            string,
            EtfConstituentWeight[]
          >;
        } catch {
          // Use baseline Form N-PORT reference catalog
        }
      }

      const cashFlow = suitability.computeCashFlow(profile);
      return lookThrough.analyze(profile, cashFlow, override);
    },
  };
}
