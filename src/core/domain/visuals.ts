import { z } from "zod";
import {
  DecisionGateSchema,
  OpportunityCostAlternativeSchema,
  PositionSizingPlanSchema,
  TaxAndCostImpactSchema,
} from "./decision";

export const PriceChartPointSchema = z.object({
  date: z.string(),
  close: z.number(),
});

export const PriceCatalystMarkerSchema = z.object({
  date: z.string(),
  title: z.string(),
  authority: z.enum(["primary_official", "reputable_secondary"]),
  temporalRelation: z.string(),
  url: z.string(),
});

export type PriceCatalystMarker = z.infer<typeof PriceCatalystMarkerSchema>;

export const PriceSparklineVisualSchema = z.object({
  symbol: z.string(),
  currency: z.string(),
  windowStart: z.string(),
  windowEnd: z.string(),
  returnPct: z.number(),
  peakHigh: z.number(),
  peakDate: z.string(),
  troughLow: z.number(),
  troughDate: z.string(),
  peakToTroughPct: z.number(),
  points: z.array(PriceChartPointSchema),
  catalysts: z.array(PriceCatalystMarkerSchema).default([]),
});

export type PriceSparklineVisual = z.infer<typeof PriceSparklineVisualSchema>;

export const AttributionBarItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  contributionPct: z.number(),
  significant: z.boolean(),
  isResidual: z.boolean().default(false),
  detail: z.string().optional(),
});

export type AttributionBarItem = z.infer<typeof AttributionBarItemSchema>;

export const AttributionWaterfallVisualSchema = z.object({
  targetSymbol: z.string(),
  windowStart: z.string(),
  windowEnd: z.string(),
  actualReturnPct: z.number(),
  totalExplainedReturnPct: z.number(),
  unexplainedResidualPct: z.number(),
  rSquared: z.number(),
  bars: z.array(AttributionBarItemSchema),
});

export type AttributionWaterfallVisual = z.infer<
  typeof AttributionWaterfallVisualSchema
>;

export const CausalDriverNodeSchema = z.object({
  symbol: z.string(),
  label: z.string(),
  relationType: z.enum(["direct", "indirect"]),
  windowReturnPct: z.number(),
  correlation: z.number(),
  statisticallySignificant: z.boolean(),
  leadLagNote: z.string(),
  mechanism: z.string(),
});

export type CausalDriverNode = z.infer<typeof CausalDriverNodeSchema>;

export const CausalChainVisualSchema = z.object({
  targetSymbol: z.string(),
  targetWindowReturnPct: z.number(),
  windowStart: z.string(),
  windowEnd: z.string(),
  drivers: z.array(CausalDriverNodeSchema),
  multiHopPaths: z
    .array(
      z.object({
        nodes: z.array(z.string()),
        summary: z.string(),
      })
    )
    .default([]),
});

export type CausalChainVisual = z.infer<typeof CausalChainVisualSchema>;

export const GuardrailMetricSchema = z.object({
  id: z.string(),
  label: z.string(),
  currentValue: z.number(),
  limitValue: z.number(),
  unit: z.enum(["pct", "months"]),
  direction: z.enum(["max", "min"]),
  status: z.enum(["ok", "near", "breach", "excluded"]),
  detail: z.string(),
});

export type GuardrailMetric = z.infer<typeof GuardrailMetricSchema>;

export const PortfolioGuardrailsVisualSchema = z.object({
  investorName: z.string(),
  impactSummary: z
    .object({
      symbol: z.string(),
      movePct: z.number(),
      dollarImpactUsd: z.number(),
      portfolioImpactPct: z.number(),
      dipBuyHeadroomUsd: z.number(),
    })
    .nullable()
    .default(null),
  metrics: z.array(GuardrailMetricSchema),
});

export type PortfolioGuardrailsVisual = z.infer<
  typeof PortfolioGuardrailsVisualSchema
>;

export const DecisionGatesVisualSchema = z.object({
  symbol: z.string(),
  finalDecision: z.enum(["Consider", "Hold / Monitor", "No Action", "Avoid"]),
  compositeResearchScore: z.number(),
  overrideReason: z.string().nullable(),
  gates: z.array(DecisionGateSchema),
  positionSizing: PositionSizingPlanSchema,
  taxAndCostImpact: TaxAndCostImpactSchema.optional(),
  opportunityCostAlternatives: z.array(OpportunityCostAlternativeSchema).optional(),
  preferredAlternativeSummary: z.string().nullable().optional(),
});

export type DecisionGatesVisual = z.infer<typeof DecisionGatesVisualSchema>;

export const AssistantVisualBriefSchema = z.object({
  priceChart: PriceSparklineVisualSchema.optional(),
  attributionChart: AttributionWaterfallVisualSchema.optional(),
  causalChain: CausalChainVisualSchema.optional(),
  portfolioGuardrails: PortfolioGuardrailsVisualSchema.optional(),
  decisionGates: DecisionGatesVisualSchema.optional(),
});

export type AssistantVisualBrief = z.infer<typeof AssistantVisualBriefSchema>;
