import type { ScopedTool } from "@/core/ports/agent";
import type { FundamentalsPort } from "@/core/ports/fundamentals";
import { DataQualityGuardService } from "@/core/services/data-quality-guard.service";

const qualityGuard = new DataQualityGuardService();

/**
 * Official SEC EDGAR XBRL Fundamentals Tool (`fetch_company_fundamentals`):
 * pulls real audited GAAP revenue, growth, net margin, operating cash flow, cash, debt, and EPS.
 */
export function createFundamentalsTool(port: FundamentalsPort): ScopedTool {
  return {
    name: "fetch_company_fundamentals",
    category: "market_data",
    description:
      "Fetch audited GAAP financial fundamentals directly from U.S. SEC EDGAR XBRL filings (annual revenue, YoY revenue growth %, net income, profit margin %, operating cash flow, cash vs long-term debt, diluted EPS) for any US public stock ticker.",
    inputSchema: {
      type: "object",
      properties: {
        ticker: {
          type: "string",
          description: "US public stock ticker (e.g. NVDA, AAPL, MSFT, AMD, TSLA).",
        },
      },
      required: ["ticker"],
    },
    async execute(args) {
      const ticker = String(args.ticker || "").trim();
      const fundamentals = await port.fetchFundamentals({ ticker });
      return {
        ...fundamentals,
        dataQualityWarnings: qualityGuard.checkFundamentals(fundamentals),
      };
    },
  };
}
