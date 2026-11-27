import { z } from "zod";

export const GraphNodeTypeSchema = z.enum([
  "ASSET",
  "COMPANY",
  "SECTOR",
  "MACRO",
  "EVENT",
]);
export type GraphNodeType = z.infer<typeof GraphNodeTypeSchema>;

export const GraphEdgeTypeSchema = z.enum(["ECONOMIC", "QUANTITATIVE", "EVENT"]);
export type GraphEdgeType = z.infer<typeof GraphEdgeTypeSchema>;

export const GraphNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  type: GraphNodeTypeSchema,
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  edgeType: GraphEdgeTypeSchema,
  mechanism: z.string(),
  direction: z.enum(["POSITIVE", "NEGATIVE", "REGIME_DEPENDENT"]),
  method: z.string().optional(),
  window: z.string().optional(),
  lag: z.number().int().optional(),
  strength: z.number().optional(),
  pValue: z.number().optional(),
  fdrAdjustedPValue: z.number().optional(),
  outOfSamplePassed: z.boolean().optional(),
  sourceReference: z.string(),
  evidenceLineageIds: z.array(z.string()).default([]),
  testedAt: z.string(),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const MarketEventRecordSchema = z.object({
  eventId: z.string(),
  eventType: z.string(),
  title: z.string(),
  entities: z.array(z.string()),
  eventTime: z.string(),
  sourceUrl: z.string(),
  abnormalReturnPct: z.number().optional(),
  cumulativeAbnormalReturnPct: z.number().optional(),
});
export type MarketEventRecord = z.infer<typeof MarketEventRecordSchema>;

export const GraphPathSchema = z.object({
  nodes: z.array(z.string()),
  hops: z.number().int().nonnegative(),
  edges: z.array(GraphEdgeSchema),
  chainSummary: z.string(),
});
export type GraphPath = z.infer<typeof GraphPathSchema>;
