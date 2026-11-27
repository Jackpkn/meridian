import type { GraphEdgeType } from "@/core/domain/graph";
import type { ScopedTool } from "@/core/ports/agent";
import type { KnowledgeGraphPort } from "@/core/ports/graph";

/**
 * Unified 3-Layer Knowledge Graph Tool (`query_knowledge_graph`):
 * Traverses multi-hop indirect paths across Economic, Quantitative, and Event edges,
 * inspects evidence provenance behind every edge, and records newly validated links/events.
 */
export function createKnowledgeGraphTool(graph: KnowledgeGraphPort): ScopedTool {
  return {
    name: "query_knowledge_graph",
    category: "quant",
    description:
      "Query or update Meridian's persistent 3-layer Financial Knowledge Graph (ECONOMIC + QUANTITATIVE + EVENT edges). Find multi-hop indirect dependency paths (e.g. US_INTEREST_RATES -> US_REAL_YIELD -> NASDAQ -> NVDA -> TSM), inspect evidence provenance behind every edge, persist newly validated mathematical relationships, or record market events with abnormal returns.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "find_paths",
            "get_neighbors",
            "upsert_validated_edge",
            "record_market_event",
            "get_stats",
          ],
          description: "Knowledge graph operation.",
        },
        from_node: {
          type: "string",
          description: "Starting asset/macro/company/sector node (e.g. US_INTEREST_RATES, GOLD, NVDA, BTC, USDJPY).",
        },
        to_node: {
          type: "string",
          description: "Optional destination node for multi-hop path discovery or edge creation.",
        },
        max_hops: {
          type: "number",
          description: "Maximum traversal hops (1..4, default 3).",
        },
        edge_type: {
          type: "string",
          enum: ["ECONOMIC", "QUANTITATIVE", "EVENT"],
          description: "Edge layer type when inserting or filtering.",
        },
        mechanism: {
          type: "string",
          description: "Economic/event explanation for the edge.",
        },
        direction: {
          type: "string",
          enum: ["POSITIVE", "NEGATIVE", "REGIME_DEPENDENT"],
          description: "Relationship sign.",
        },
        method: {
          type: "string",
          description: "Validation method (e.g. ROLLING_OLS, PARTIAL_CORR, GRANGER_FTEST, EVENT_STUDY_AR).",
        },
        strength: {
          type: "number",
          description: "Measured correlation, beta, or abnormal return %.",
        },
        p_value: {
          type: "number",
          description: "Raw statistical p-value.",
        },
        fdr_adjusted_p_value: {
          type: "number",
          description: "Benjamini-Hochberg FDR adjusted p-value.",
        },
        out_of_sample_passed: {
          type: "boolean",
          description: "Whether the link passed out-of-sample split validation.",
        },
        source_reference: {
          type: "string",
          description: "Primary URL, filing reference, or empirical test citation.",
        },
        event_title: {
          type: "string",
          description: "Event title when action='record_market_event'.",
        },
        event_type: {
          type: "string",
          description: "Event category (e.g. EXPORT_RESTRICTION, FOMC_DECISION, EARNINGS_8K).",
        },
        entities: {
          type: "array",
          items: { type: "string" },
          description: "Affected assets/companies/sectors when recording an event.",
        },
      },
      required: ["action"],
    },
    async execute(args) {
      const action = String(args.action || "get_stats");
      const edgeTypeFilter =
        typeof args.edge_type === "string"
          ? ([args.edge_type] as GraphEdgeType[])
          : undefined;

      if (action === "get_stats") {
        return { stats: graph.getStats(), recentEvents: graph.listEvents().slice(-10) };
      }

      if (action === "get_neighbors") {
        const node = String(args.from_node || "GOLD");
        return {
          ...graph.getNeighbors(node, edgeTypeFilter),
          relatedEvents: graph.listEvents(node),
        };
      }

      if (action === "find_paths") {
        const from = String(args.from_node || "US_INTEREST_RATES");
        const to = typeof args.to_node === "string" ? args.to_node : undefined;
        const paths = graph.findMultiHopPaths({
          from,
          to,
          maxHops: Number(args.max_hops) || 3,
          edgeTypes: edgeTypeFilter,
        });
        return { from, to: to ?? null, pathCount: paths.length, paths };
      }

      if (action === "upsert_validated_edge") {
        const from = String(args.from_node || "");
        const to = String(args.to_node || "");
        if (!from || !to) {
          return { status: "error", message: "from_node and to_node are required." };
        }
        const edgeType = (args.edge_type as GraphEdgeType) || "QUANTITATIVE";
        const edgeId = `${edgeType.toLowerCase()}_${from.toLowerCase()}_${to.toLowerCase()}`;
        graph.upsertEdge({
          id: edgeId,
          from,
          to,
          edgeType,
          mechanism: String(args.mechanism || "Empirically validated market relationship"),
          direction:
            (args.direction as "POSITIVE" | "NEGATIVE" | "REGIME_DEPENDENT") ||
            "REGIME_DEPENDENT",
          method: typeof args.method === "string" ? args.method : "QUANT_VALIDATION",
          strength: typeof args.strength === "number" ? args.strength : undefined,
          pValue: typeof args.p_value === "number" ? args.p_value : undefined,
          fdrAdjustedPValue:
            typeof args.fdr_adjusted_p_value === "number"
              ? args.fdr_adjusted_p_value
              : undefined,
          outOfSamplePassed:
            typeof args.out_of_sample_passed === "boolean"
              ? args.out_of_sample_passed
              : undefined,
          sourceReference: String(
            args.source_reference || "Meridian Quantitative Validation Engine"
          ),
          evidenceLineageIds: [],
          testedAt: new Date().toISOString(),
        });
        return { status: "saved", edgeId, stats: graph.getStats() };
      }

      if (action === "record_market_event") {
        const eventId = `EVT_${Date.now()}`;
        const entities = Array.isArray(args.entities)
          ? args.entities.map(String)
          : typeof args.from_node === "string"
            ? [args.from_node]
            : [];
        graph.recordEvent({
          eventId,
          eventType: String(args.event_type || "MARKET_CATALYST"),
          title: String(args.event_title || args.mechanism || "Market Event"),
          entities,
          eventTime: new Date().toISOString(),
          sourceUrl: String(args.source_reference || "primary_feed"),
          abnormalReturnPct:
            typeof args.strength === "number" ? args.strength : undefined,
        });
        return { status: "recorded", eventId, linkedEntities: entities };
      }

      return { status: "error", message: `Unsupported action: ${action}` };
    },
  };
}
