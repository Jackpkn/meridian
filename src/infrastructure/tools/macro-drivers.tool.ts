import type { ScopedTool } from "@/core/ports/agent";
import type { MacroSeriesPort } from "@/core/ports/market";
import { DEFAULT_GOLD_MACRO_SERIES } from "@/infrastructure/market/fred-macro.adapter";

/**
 * Step 2 Tool: Official Federal Reserve (FRED) macro drivers over the matching window.
 * Zero blog noise — authoritative primary series (US 10Y Real Yield, Broad USD, 2Y Yield, Breakevens, VIX).
 */
export function createMacroDriversTool(macroPort: MacroSeriesPort): ScopedTool {
  return {
    name: "fetch_macro_drivers",
    category: "market_data",
    description:
      "Fetch official Federal Reserve (FRED) macro series over a date window: DFII10 (10Y TIPS real yield), DTWEXBGS (Broad USD), DGS2 (2Y Treasury), DGS10 (10Y Treasury), T10YIE (10Y breakeven inflation), VIXCLS (VIX).",
    inputSchema: {
      type: "object",
      properties: {
        series_ids: {
          type: "array",
          items: { type: "string" },
          description:
            "FRED series IDs (defaults to ['DFII10', 'DTWEXBGS', 'DGS2', 'T10YIE']).",
        },
        lookback_days: {
          type: "number",
          description: "Lookback window in days (default 45).",
        },
      },
    },
    async execute(args) {
      const seriesIds = Array.isArray(args.series_ids)
        ? args.series_ids.map(String)
        : DEFAULT_GOLD_MACRO_SERIES;
      const lookbackDays = Number(args.lookback_days) || 45;
      const snapshots = await macroPort.fetchMacroSeries({
        seriesIds,
        lookbackDays,
      });

      return {
        provider: macroPort.providerName,
        seriesCount: snapshots.length,
        drivers: snapshots.map((s) => ({
          seriesId: s.seriesId,
          label: s.label,
          unit: s.unit,
          source: s.source,
          windowStart: s.windowStart,
          windowEnd: s.windowEnd,
          startValue: s.startValue,
          endValue: s.endValue,
          delta: s.delta,
          deltaPct: s.deltaPct,
          observations: s.points.length,
        })),
      };
    },
  };
}
