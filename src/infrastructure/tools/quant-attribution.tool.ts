import type { ScopedTool } from "@/core/ports/agent";
import type { MacroSeriesPort, MarketPricePort } from "@/core/ports/market";
import { EconomicGraphService } from "@/core/services/economic-graph.service";
import { QuantAttributionService } from "@/core/services/quant-attribution.service";

/**
 * Step 3 Tool: Quantitative Factor Attribution & Residual Isolation.
 * Automatically picks asset-class-specific FRED drivers (FX rates, credit spreads, real yields,
 * foreign yields) via EconomicGraphService and runs OLS + Benjamini-Hochberg FDR.
 */
export function createQuantAttributionTool(
  pricePort: MarketPricePort,
  macroPort: MacroSeriesPort,
  quantService: QuantAttributionService,
  economicGraph = new EconomicGraphService()
): ScopedTool {
  return {
    name: "run_quant_attribution",
    category: "quant",
    description:
      "Run real statistical factor attribution (multivariate OLS regression, rolling correlation, R-squared, Benjamini-Hochberg FDR p-values) for ANY asset (Gold, Forex, Crypto, Equities, Bonds) vs asset-appropriate official FRED macro drivers, isolating explained return % vs unexplained residual %.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Target asset symbol (e.g. GLD, GC=F, BTC, USDJPY, EURUSD, NVDA, TLT).",
        },
        driver_series_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional FRED macro driver IDs. If omitted, automatically selects optimal drivers for the asset's class (including HY credit spreads, foreign yields, FX, or real yields).",
        },
        regression_days: {
          type: "number",
          description: "Historical calibration window in days (default 90).",
        },
        evaluation_days: {
          type: "number",
          description: "Recent move window to attribute in trading days (default 10).",
        },
      },
      required: ["symbol"],
    },
    async execute(args) {
      const symbol = String(args.symbol || "GLD").trim();
      const seriesIds = Array.isArray(args.driver_series_ids)
        ? args.driver_series_ids.map(String)
        : economicGraph.getRecommendedFredSeries(symbol);
      const regressionDays = Math.min(250, Math.max(30, Number(args.regression_days) || 90));
      const evaluationDays = Math.min(60, Math.max(2, Number(args.evaluation_days) || 10));

      const [priceWindow, drivers] = await Promise.all([
        pricePort.fetchPriceWindow({ symbol, lookbackDays: regressionDays }),
        macroPort.fetchMacroSeries({ seriesIds, lookbackDays: regressionDays }),
      ]);

      return quantService.analyze({
        priceWindow,
        drivers,
        evaluationDays,
      });
    },
  };
}
