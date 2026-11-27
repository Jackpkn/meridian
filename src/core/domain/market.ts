import { z } from "zod";

export const PriceBarSchema = z.object({
  date: z.string(), // YYYY-MM-DD (UTC)
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number().nonnegative(),
});

export type PriceBar = z.infer<typeof PriceBarSchema>;

export const MarketMoveWindowSchema = z.object({
  requestedSymbol: z.string(),
  resolvedSymbol: z.string(),
  provider: z.string(),
  currency: z.string(),
  lookbackDays: z.number().int().positive(),
  windowStart: z.string(),
  windowEnd: z.string(),
  startClose: z.number(),
  endClose: z.number(),
  returnPct: z.number(),
  peakHigh: z.number(),
  peakDate: z.string(),
  troughLow: z.number(),
  troughDate: z.string(),
  peakToTroughPct: z.number(),
  latestVolume: z.number(),
  averageVolume: z.number(),
  volumeZScore: z.number(),
  /** Explicitly discloses whether returns reflect split/dividend-adjusted closes or raw spot closes. */
  priceBasis: z.enum(["adjusted_total_return", "spot_close"]).optional(),
  /** ISO timestamp of when the price window was fetched from the upstream feed. */
  fetchedAt: z.string().optional(),
  bars: z.array(PriceBarSchema),
});

export type MarketMoveWindow = z.infer<typeof MarketMoveWindowSchema>;

export const MacroSeriesPointSchema = z.object({
  date: z.string(),
  value: z.number(),
});

export type MacroSeriesPoint = z.infer<typeof MacroSeriesPointSchema>;

export const MacroDriverSnapshotSchema = z.object({
  seriesId: z.string(),
  label: z.string(),
  unit: z.enum(["pct_points", "index", "usd", "percent"]),
  source: z.string(),
  windowStart: z.string(),
  windowEnd: z.string(),
  startValue: z.number(),
  endValue: z.number(),
  delta: z.number(),
  deltaPct: z.number(),
  points: z.array(MacroSeriesPointSchema),
});

export type MacroDriverSnapshot = z.infer<typeof MacroDriverSnapshotSchema>;

export const QuantFactorResultSchema = z.object({
  factorId: z.string(),
  label: z.string(),
  unit: z.enum(["pct_points", "index", "usd", "percent"]),
  rollingCorrelation: z.number(),
  olsBeta: z.number(),
  tStatistic: z.number(),
  pValue: z.number(),
  fdrAdjustedPValue: z.number(),
  statisticallySignificant: z.boolean(),
  factorMoveOverWindow: z.number(),
  explainedReturnPct: z.number(),
  note: z.string(),
});

export type QuantFactorResult = z.infer<typeof QuantFactorResultSchema>;

export const QuantAttributionReportSchema = z.object({
  targetSymbol: z.string(),
  windowStart: z.string(),
  windowEnd: z.string(),
  alignedObservations: z.number().int().nonnegative(),
  actualReturnPct: z.number(),
  totalExplainedReturnPct: z.number(),
  unexplainedResidualPct: z.number(),
  rSquared: z.number(),
  factors: z.array(QuantFactorResultSchema),
  caveat: z.string(),
});

export type QuantAttributionReport = z.infer<typeof QuantAttributionReportSchema>;

export const SourceAuthoritySchema = z.enum([
  "primary_official",
  "reputable_secondary",
  "unverified_noise",
]);

export type SourceAuthority = z.infer<typeof SourceAuthoritySchema>;

export const TemporalRelationSchema = z.enum([
  "pre_move_catalyst",
  "concurrent_window",
  "post_hoc_commentary",
  "undated",
]);

export type TemporalRelation = z.infer<typeof TemporalRelationSchema>;

export const RawFeedArticleSchema = z.object({
  url: z.string(),
  title: z.string(),
  text: z.string().default(""),
  publishedAt: z.string().optional(),
  sourceName: z.string().optional(),
  publisherDomain: z.string().optional(),
});

export type RawFeedArticle = z.infer<typeof RawFeedArticleSchema>;

export const AuditedLineageSchema = z.object({
  lineageId: z.string(),
  canonicalUrl: z.string(),
  title: z.string(),
  excerpt: z.string(),
  publishedAt: z.string().nullable(),
  authority: SourceAuthoritySchema,
  temporalRelation: TemporalRelationSchema,
  /** Explicit causal discipline: pre-move publication alone is only a candidate until quantitatively corroborated. */
  causalityStatus: z
    .enum([
      "corroborated_driver",
      "pre_move_candidate",
      "concurrent_unverified",
      "post_hoc_commentary",
    ])
    .optional(),
  syndicatedCopyCount: z.number().int().nonnegative(),
  syndicatedUrls: z.array(z.string()),
  reliabilityScore: z.number().min(0).max(100),
  relevanceScore: z.number().min(0).max(100),
  compositeScore: z.number().min(0).max(100),
  entityIds: z.array(z.string()).optional(),
  bm25Score: z.number().min(0).max(1).optional(),
});

export type AuditedLineage = z.infer<typeof AuditedLineageSchema>;

export const RejectedSourceSchema = z.object({
  url: z.string(),
  title: z.string(),
  reason: z.enum([
    "exact_text_duplicate",
    "near_duplicate_syndication",
    "unverified_noise_domain",
  ]),
  lineageId: z.string().optional(),
});

export type RejectedSource = z.infer<typeof RejectedSourceSchema>;

export const PrimaryEvidenceReportSchema = z.object({
  inputCount: z.number().int().nonnegative(),
  keptLineageCount: z.number().int().nonnegative(),
  rejectedCount: z.number().int().nonnegative(),
  syndicatedDuplicatesCollapsed: z.number().int().nonnegative(),
  noiseDomainsRejected: z.number().int().nonnegative(),
  lineages: z.array(AuditedLineageSchema),
  claims: z.array(z.any()),
  conflicts: z.array(z.any()),
  auditTrailRejected: z.array(RejectedSourceSchema),
});

export type PrimaryEvidenceReport = z.infer<typeof PrimaryEvidenceReportSchema>;

export const MarketImpactResultSchema = z.object({
  investorName: z.string(),
  symbol: z.string(),
  movePct: z.number(),
  matchingHoldings: z.array(
    z.object({
      symbol: z.string(),
      name: z.string(),
      assetClass: z.string(),
      currentValueUsd: z.number(),
      weightPct: z.number(),
      estimatedDollarImpactUsd: z.number(),
      postMoveValueUsd: z.number(),
    })
  ),
  totalDollarImpactUsd: z.number(),
  totalPortfolioImpactPct: z.number(),
  postImpactWeightPct: z.number().optional(),
  dipBuyHeadroomUsd: z.number(),
  emergencyRunwayMonths: z.number(),
  monthlyInvestableSurplusUsd: z.number(),
  constraintSummary: z.array(z.string()),
});

export type MarketImpactResult = z.infer<typeof MarketImpactResultSchema>;
