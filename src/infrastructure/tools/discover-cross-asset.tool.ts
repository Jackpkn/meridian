import type { ScopedTool } from "@/core/ports/agent";
import type { KnowledgeGraphPort } from "@/core/ports/graph";
import type { MarketPricePort } from "@/core/ports/market";
import { CrossAssetDiscoveryService } from "@/core/services/cross-asset-discovery.service";
import { EconomicGraphService } from "@/core/services/economic-graph.service";

/**
 * Layer 1 + Layer 2 Direct & Indirect Cross-Asset Discovery Tool:
 * Maps direct peers + second-order indirect transmission channels, computes lead/lag + FDR,
 * and auto-persists FDR-validated quantitative edges into the persistent 3-layer Knowledge Graph.
 */
export function createCrossAssetDiscoveryTool(
  pricePort: MarketPricePort,
  economicGraph: EconomicGraphService,
  discoveryService: CrossAssetDiscoveryService,
  knowledgeGraph?: KnowledgeGraphPort
): ScopedTool {
  return {
    name: "discover_cross_asset_drivers",
    category: "quant",
    description:
      "Discover BOTH direct and indirect second-order cross-asset drivers for ANY asset (Gold, Forex pairs like USDJPY/EURUSD, Crypto like BTC/ETH, Equities like NVDA, or Bonds). Scans DXY, US10Y, USD/JPY carry trade, VIX, HY credit, Oil, sector peers, QQQ, Gold, and BTC with 1-day lead/lag and Benjamini-Hochberg FDR testing.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description:
            "Target asset to investigate (e.g. GLD, GOLD, BTC, ETH, USDJPY, EURUSD, USDINR, NVDA, TLT).",
        },
        lookback_days: {
          type: "number",
          description: "Historical calibration window in days (default 60).",
        },
        evaluation_days: {
          type: "number",
          description: "Recent move window to measure co-movement returns (default 10).",
        },
      },
      required: ["symbol"],
    },
    async execute(args) {
      const symbol = String(args.symbol || "GLD").trim();
      const lookbackDays = Math.min(180, Math.max(25, Number(args.lookback_days) || 60));
      const evaluationDays = Math.min(45, Math.max(3, Number(args.evaluation_days) || 10));

      const target = await pricePort.fetchPriceWindow({ symbol, lookbackDays });
      const links = economicGraph.getTransmissionCandidates(symbol);

      const settled = await Promise.allSettled(
        links.map(async (link) => ({
          link,
          window: await pricePort.fetchPriceWindow({
            symbol: link.symbol,
            lookbackDays,
          }),
        }))
      );

      const candidates = settled
        .filter(
          (
            r
          ): r is PromiseFulfilledResult<{
            link: (typeof links)[number];
            window: Awaited<ReturnType<MarketPricePort["fetchPriceWindow"]>>;
          }> => r.status === "fulfilled"
        )
        .map((r) => r.value);

      const report = discoveryService.discover({
        target,
        candidates,
        evaluationDays,
      });

      // Persist FDR-validated quantitative edges into the unified 3-layer Knowledge Graph
      if (knowledgeGraph) {
        const validated = [
          ...report.directDrivers,
          ...report.indirectDrivers,
        ].filter((s) => s.statisticallySignificant);
        for (const sig of validated) {
          knowledgeGraph.upsertEdge({
            id: `quant_${sig.symbol.toLowerCase()}_${report.targetSymbol.toLowerCase()}`,
            from: sig.symbol,
            to: report.targetSymbol,
            edgeType: "QUANTITATIVE",
            mechanism: sig.economicMechanism,
            direction: sig.sameDayCorrelation >= 0 ? "POSITIVE" : "NEGATIVE",
            method: "CROSS_ASSET_CORR_FDR",
            window: `${lookbackDays}D`,
            lag: Math.abs(sig.driverLeadsBy1DayCorr) > Math.abs(sig.sameDayCorrelation) + 0.12 ? 1 : 0,
            strength: sig.sameDayCorrelation,
            pValue: sig.pValue,
            fdrAdjustedPValue: sig.fdrAdjustedPValue,
            sourceReference: `Meridian Cross-Asset Scanner (${report.windowStart} to ${report.windowEnd})`,
            evidenceLineageIds: [],
            testedAt: new Date().toISOString(),
          });
        }
      }

      return report;
    },
  };
}
