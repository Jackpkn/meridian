import type {
  GraphEdge,
  GraphEdgeType,
  GraphNode,
  GraphPath,
  MarketEventRecord,
} from "../domain/graph";

export interface KnowledgeGraphPort {
  upsertNode(node: GraphNode): void;
  upsertEdge(edge: GraphEdge): void;
  recordEvent(event: MarketEventRecord): void;
  getNeighbors(
    nodeId: string,
    edgeTypes?: GraphEdgeType[]
  ): { node: GraphNode | null; outgoing: GraphEdge[]; incoming: GraphEdge[] };
  findMultiHopPaths(params: {
    from: string;
    to?: string;
    maxHops?: number;
    edgeTypes?: GraphEdgeType[];
  }): GraphPath[];
  listEvents(entity?: string): MarketEventRecord[];
  getStats(): {
    nodeCount: number;
    edgeCount: number;
    eventCount: number;
    byEdgeType: Record<GraphEdgeType, number>;
  };
}
