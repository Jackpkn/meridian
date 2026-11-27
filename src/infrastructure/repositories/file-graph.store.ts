import * as fs from "node:fs";
import * as path from "node:path";
import type {
  GraphEdge,
  GraphEdgeType,
  GraphNode,
  GraphPath,
  MarketEventRecord,
} from "@/core/domain/graph";
import type { KnowledgeGraphPort } from "@/core/ports/graph";

const DOCUMENTED_ECONOMIC_NODES: GraphNode[] = [
  { id: "US_INTEREST_RATES", label: "US Policy & Treasury Rates", type: "MACRO" },
  { id: "US_REAL_YIELD", label: "US 10Y TIPS Real Yield (DFII10)", type: "MACRO" },
  { id: "US_DOLLAR", label: "US Dollar Index (DXY / DTWEXBGS)", type: "MACRO" },
  { id: "USDJPY", label: "USD/JPY Carry Trade Proxy", type: "ASSET" },
  { id: "HY_CREDIT_SPREAD", label: "US High-Yield Credit Spreads", type: "MACRO" },
  { id: "CRUDE_OIL", label: "WTI / Brent Crude Oil", type: "ASSET" },
  { id: "INFLATION_BREAKEVEN", label: "10Y Breakeven Inflation (T10YIE)", type: "MACRO" },
  { id: "GOLD", label: "Gold Bullion (GC=F / GLD / IAU)", type: "ASSET" },
  { id: "NASDAQ", label: "Nasdaq-100 Growth Equities (QQQ)", type: "SECTOR" },
  { id: "SEMICONDUCTORS", label: "Semiconductor Sector (SMH)", type: "SECTOR" },
  { id: "NVDA", label: "NVIDIA Corp (NVDA)", type: "COMPANY" },
  { id: "TSM", label: "TSMC Foundry Supplier (TSM)", type: "COMPANY" },
  { id: "AMD", label: "AMD GPU Competitor (AMD)", type: "COMPANY" },
  { id: "BTC", label: "Bitcoin (BTC / IBIT)", type: "ASSET" },
  { id: "ETH", label: "Ethereum (ETH)", type: "ASSET" },
];

const DOCUMENTED_ECONOMIC_EDGES: GraphEdge[] = [
  { id: "econ_rates_realyield", from: "US_INTEREST_RATES", to: "US_REAL_YIELD", edgeType: "ECONOMIC", mechanism: "Policy tightening raises inflation-adjusted Treasury real yields", direction: "POSITIVE", sourceReference: "Federal Reserve Monetary Policy Framework", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_realyield_gold", from: "US_REAL_YIELD", to: "GOLD", edgeType: "ECONOMIC", mechanism: "Higher real yields raise opportunity cost of holding non-yielding bullion", direction: "NEGATIVE", sourceReference: "World Gold Council Real-Rate Opportunity Cost Model", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_usd_gold", from: "US_DOLLAR", to: "GOLD", edgeType: "ECONOMIC", mechanism: "Stronger USD makes dollar-denominated bullion costlier for foreign buyers", direction: "NEGATIVE", sourceReference: "BIS Commodity-FX Transmission Research", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_realyield_nasdaq", from: "US_REAL_YIELD", to: "NASDAQ", edgeType: "ECONOMIC", mechanism: "Higher discount rates compress long-duration tech & growth multiples", direction: "NEGATIVE", sourceReference: "Equity Duration Valuation Theory", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_nasdaq_nvda", from: "NASDAQ", to: "NVDA", edgeType: "ECONOMIC", mechanism: "Mega-cap growth index beta & passive ETF capital flows", direction: "POSITIVE", sourceReference: "Index Composition & Factor Beta Literature", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_nvda_tsm", from: "NVDA", to: "TSM", edgeType: "ECONOMIC", mechanism: "Primary wafer & CoWoS advanced packaging foundry supply dependency", direction: "POSITIVE", sourceReference: "SEC Form 10-K Supply Chain Disclosures (NVDA / TSM)", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_nvda_amd", from: "NVDA", to: "AMD", edgeType: "ECONOMIC", mechanism: "AI datacenter GPU demand & competitive valuation read-through", direction: "POSITIVE", sourceReference: "Semiconductor Industry Structure", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_nvda_smh", from: "NVDA", to: "SEMICONDUCTORS", edgeType: "ECONOMIC", mechanism: "Top-weighted semiconductor ETF component driving sector sentiment", direction: "POSITIVE", sourceReference: "VanEck SMH Holdings & Sector Weighting", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_jpy_btc", from: "USDJPY", to: "BTC", edgeType: "ECONOMIC", mechanism: "Yen carry-trade unwind drains global leverage across 24/7 crypto markets", direction: "POSITIVE", sourceReference: "BIS Global Liquidity & Carry Trade Deleveraging", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_jpy_nasdaq", from: "USDJPY", to: "NASDAQ", edgeType: "ECONOMIC", mechanism: "Carry-trade margin calls force cross-asset equity deleveraging", direction: "POSITIVE", sourceReference: "IMF Global Financial Stability Report", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_oil_breakeven", from: "CRUDE_OIL", to: "INFLATION_BREAKEVEN", edgeType: "ECONOMIC", mechanism: "Energy price shocks lift headline CPI & market inflation expectations", direction: "POSITIVE", sourceReference: "Federal Reserve Energy Pass-Through Studies", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_hy_btc", from: "HY_CREDIT_SPREAD", to: "BTC", edgeType: "ECONOMIC", mechanism: "Widening credit spreads tighten financial conditions and risk appetite", direction: "NEGATIVE", sourceReference: "Macro Credit-Liquidity Regime Research", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
  { id: "econ_btc_eth", from: "BTC", to: "ETH", edgeType: "ECONOMIC", mechanism: "Primary digital-asset liquidity & collateral beta channel", direction: "POSITIVE", sourceReference: "Digital Asset Market Microstructure", evidenceLineageIds: [], testedAt: "2026-11-27T00:00:00Z" },
];

const NODE_ALIASES: Record<string, string> = {
  GLD: "GOLD",
  IAU: "GOLD",
  "GC=F": "GOLD",
  XAU: "GOLD",
  DFII10: "US_REAL_YIELD",
  DXY: "US_DOLLAR",
  DTWEXBGS: "US_DOLLAR",
  "DX-Y.NYB": "US_DOLLAR",
  DGS2: "US_INTEREST_RATES",
  DGS10: "US_INTEREST_RATES",
  "^TNX": "US_INTEREST_RATES",
  QQQ: "NASDAQ",
  QQQM: "NASDAQ",
  SMH: "SEMICONDUCTORS",
  "JPY=X": "USDJPY",
  "USD/JPY": "USDJPY",
  BAMLH0A0HYM2: "HY_CREDIT_SPREAD",
  HYG: "HY_CREDIT_SPREAD",
  "CL=F": "CRUDE_OIL",
  OIL: "CRUDE_OIL",
  T10YIE: "INFLATION_BREAKEVEN",
  IBIT: "BTC",
  BTCUSDT: "BTC",
};

function normalizeNodeId(id: string): string {
  const up = id.trim().toUpperCase().replace(/\s+/g, "_");
  return NODE_ALIASES[up] ?? up;
}

/**
 * Persistent 3-Layer Financial Knowledge Graph Store (Economic + Quantitative + Event).
 * Supports multi-hop BFS path discovery and full evidence provenance on every edge.
 */
export class FileKnowledgeGraphStore implements KnowledgeGraphPort {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<string, GraphEdge>();
  private readonly events = new Map<string, MarketEventRecord>();
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "graph", "knowledge-graph.json");
    for (const n of DOCUMENTED_ECONOMIC_NODES) this.nodes.set(n.id, n);
    for (const e of DOCUMENTED_ECONOMIC_EDGES) this.edges.set(e.id, e);
    this.hydrate();
  }

  upsertNode(node: GraphNode): void {
    const id = normalizeNodeId(node.id);
    this.nodes.set(id, { ...node, id });
    this.persist();
  }

  upsertEdge(edge: GraphEdge): void {
    const from = normalizeNodeId(edge.from);
    const to = normalizeNodeId(edge.to);
    if (!this.nodes.has(from)) {
      this.nodes.set(from, { id: from, label: from, type: "ASSET" });
    }
    if (!this.nodes.has(to)) {
      this.nodes.set(to, { id: to, label: to, type: "ASSET" });
    }
    this.edges.set(edge.id, { ...edge, from, to });
    this.persist();
  }

  recordEvent(event: MarketEventRecord): void {
    this.events.set(event.eventId, event);
    const eventNodeId = `EVENT:${event.eventId}`;
    this.nodes.set(eventNodeId, {
      id: eventNodeId,
      label: `${event.eventType}: ${event.title}`,
      type: "EVENT",
      metadata: { eventTime: event.eventTime, sourceUrl: event.sourceUrl },
    });

    for (const ent of event.entities) {
      const target = normalizeNodeId(ent);
      if (!this.nodes.has(target)) {
        this.nodes.set(target, { id: target, label: target, type: "ASSET" });
      }
      const edgeId = `evt_${event.eventId}_${target}`;
      this.edges.set(edgeId, {
        id: edgeId,
        from: eventNodeId,
        to: target,
        edgeType: "EVENT",
        mechanism: `${event.eventType}: ${event.title}`,
        direction:
          event.abnormalReturnPct !== undefined
            ? event.abnormalReturnPct >= 0
              ? "POSITIVE"
              : "NEGATIVE"
            : "REGIME_DEPENDENT",
        method: event.abnormalReturnPct !== undefined ? "EVENT_STUDY_AR" : "EVENT_LINK",
        strength: event.abnormalReturnPct,
        sourceReference: event.sourceUrl,
        evidenceLineageIds: [event.eventId],
        testedAt: event.eventTime,
      });
    }
    this.persist();
  }

  getNeighbors(nodeId: string, edgeTypes?: GraphEdgeType[]) {
    const id = normalizeNodeId(nodeId);
    const allowed = edgeTypes ? new Set(edgeTypes) : null;
    const all = Array.from(this.edges.values()).filter(
      (e) => !allowed || allowed.has(e.edgeType)
    );
    return {
      node: this.nodes.get(id) ?? null,
      outgoing: all.filter((e) => e.from === id),
      incoming: all.filter((e) => e.to === id),
    };
  }

  findMultiHopPaths(params: {
    from: string;
    to?: string;
    maxHops?: number;
    edgeTypes?: GraphEdgeType[];
  }): GraphPath[] {
    const start = normalizeNodeId(params.from);
    const target = params.to ? normalizeNodeId(params.to) : null;
    const maxHops = Math.min(4, Math.max(1, params.maxHops ?? 3));
    const allowed = params.edgeTypes ? new Set(params.edgeTypes) : null;

    const adj = new Map<string, GraphEdge[]>();
    for (const edge of this.edges.values()) {
      if (allowed && !allowed.has(edge.edgeType)) continue;
      const list = adj.get(edge.from) ?? [];
      list.push(edge);
      adj.set(edge.from, list);
      // Also allow undirected traversal on QUANTITATIVE edges
      if (edge.edgeType === "QUANTITATIVE") {
        const rev = adj.get(edge.to) ?? [];
        rev.push({ ...edge, from: edge.to, to: edge.from });
        adj.set(edge.to, rev);
      }
    }

    const results: GraphPath[] = [];
    const queue: Array<{ nodes: string[]; edges: GraphEdge[] }> = [
      { nodes: [start], edges: [] },
    ];

    while (queue.length > 0 && results.length < 25) {
      const current = queue.shift()!;
      const lastNode = current.nodes[current.nodes.length - 1];

      if (current.edges.length > 0) {
        if (!target || lastNode === target) {
          results.push({
            nodes: current.nodes,
            hops: current.edges.length,
            edges: current.edges,
            chainSummary: current.nodes.join(" → "),
          });
          if (target && lastNode === target) continue;
        }
      }

      if (current.edges.length >= maxHops) continue;
      for (const edge of adj.get(lastNode) ?? []) {
        if (current.nodes.includes(edge.to)) continue;
        queue.push({
          nodes: [...current.nodes, edge.to],
          edges: [...current.edges, edge],
        });
      }
    }

    return results.sort((a, b) => a.hops - b.hops);
  }

  listEvents(entity?: string): MarketEventRecord[] {
    const all = Array.from(this.events.values());
    if (!entity) return all;
    const norm = normalizeNodeId(entity);
    return all.filter((e) => e.entities.some((x) => normalizeNodeId(x) === norm));
  }

  getStats() {
    const byEdgeType: Record<GraphEdgeType, number> = {
      ECONOMIC: 0,
      QUANTITATIVE: 0,
      EVENT: 0,
    };
    for (const e of this.edges.values()) byEdgeType[e.edgeType]++;
    return {
      nodeCount: this.nodes.size,
      edgeCount: this.edges.size,
      eventCount: this.events.size,
      byEdgeType,
    };
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(
        this.filePath,
        JSON.stringify(
          {
            nodes: Array.from(this.nodes.values()),
            edges: Array.from(this.edges.values()),
            events: Array.from(this.events.values()),
          },
          null,
          2
        ),
        "utf8"
      );
    } catch {
      // Non-fatal in read-only test contexts
    }
  }

  private hydrate(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as {
        nodes?: GraphNode[];
        edges?: GraphEdge[];
        events?: MarketEventRecord[];
      };
      for (const n of parsed.nodes ?? []) this.nodes.set(n.id, n);
      for (const e of parsed.edges ?? []) this.edges.set(e.id, e);
      for (const ev of parsed.events ?? []) this.events.set(ev.eventId, ev);
    } catch {
      // Fall back to curated baseline edges
    }
  }
}
