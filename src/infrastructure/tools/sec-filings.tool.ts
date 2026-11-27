import type { ScopedTool } from "@/core/ports/agent";
import type { SecFilingsPort } from "@/core/ports/cross-asset";

/**
 * Official SEC EDGAR primary filings tool (zero API key):
 * retrieves recent 8-K material events, 10-Q/10-K earnings reports, and Form 4 insider trades.
 */
export function createSecFilingsTool(secPort: SecFilingsPort): ScopedTool {
  return {
    name: "fetch_sec_filings",
    category: "evidence",
    description:
      "Fetch official U.S. SEC EDGAR filings (8-K material events, 10-Q/10-K financial reports, Form 4 insider transactions) for any US public equity ticker (e.g. NVDA, AAPL, MSFT, TSLA, AMD).",
    inputSchema: {
      type: "object",
      properties: {
        ticker: {
          type: "string",
          description: "US stock ticker symbol (e.g. NVDA, AAPL, MSFT, TSLA).",
        },
        lookback_days: {
          type: "number",
          description: "Lookback window in days (default 45, max 365).",
        },
      },
      required: ["ticker"],
    },
    async execute(args) {
      const ticker = String(args.ticker || "").trim();
      const lookbackDays = Number(args.lookback_days) || 45;
      return secPort.fetchRecentFilings({ ticker, lookbackDays });
    },
  };
}
