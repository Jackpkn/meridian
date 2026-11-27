import { z } from "zod";

export const CompanyFundamentalsSchema = z.object({
  ticker: z.string(),
  cik: z.string(),
  entityName: z.string(),
  provider: z.string(),
  sourceUrl: z.string(),
  asOfFilingDate: z.string().nullable(),
  latestAnnualRevenueUsd: z.number().nullable(),
  priorAnnualRevenueUsd: z.number().nullable(),
  revenueYoYGrowthPct: z.number().nullable(),
  latestAnnualNetIncomeUsd: z.number().nullable(),
  netProfitMarginPct: z.number().nullable(),
  operatingCashFlowUsd: z.number().nullable(),
  cashAndEquivalentsUsd: z.number().nullable(),
  longTermDebtUsd: z.number().nullable(),
  debtToCashRatio: z.number().nullable(),
  dilutedEps: z.number().nullable(),
});

export type CompanyFundamentals = z.infer<typeof CompanyFundamentalsSchema>;

export const ScoringWeightsSchema = z.object({
  fundamentals: z.number().min(0).default(0.2),
  valuation: z.number().min(0).default(0.15),
  quality: z.number().min(0).default(0.15),
  momentum: z.number().min(0).default(0.1),
  event: z.number().min(0).default(0.1),
  portfolio_fit: z.number().min(0).default(0.15),
  risk_adjusted: z.number().min(0).default(0.15),
});

export type ScoringWeights = z.infer<typeof ScoringWeightsSchema>;

export const DecisionGateSchema = z.object({
  gateNumber: z.number().int().min(1).max(5),
  gateId: z.enum([
    "data_quality",
    "investment_quality",
    "investor_suitability",
    "portfolio_impact",
    "opportunity_timing",
  ]),
  label: z.string(),
  status: z.enum(["pass", "caution", "fail"]),
  reason: z.string(),
});

export type DecisionGate = z.infer<typeof DecisionGateSchema>;

export const PositionSizingPlanSchema = z.object({
  proposedAmountUsd: z.number(),
  maxSafeAmountUsd: z.number(),
  riskBudgetAmountUsd: z.number(),
  cashRunwayHeadroomUsd: z.number(),
  concentrationCapHeadroomUsd: z.number(),
  bindingConstraint: z.string(),
  estimatedDownsideLossPct: z.number(),
  maxAcceptablePortfolioLossUsd: z.number(),
  entryStrategy: z.enum(["lump_sum", "staged_tranches", "do_not_enter"]),
  recommendedTranches: z.number().int().min(0).max(6),
  trancheSizeUsd: z.number(),
  sizingNote: z.string(),
});

export type PositionSizingPlan = z.infer<typeof PositionSizingPlanSchema>;

export const TaxAndCostImpactSchema = z.object({
  action: z.enum(["buy", "sell", "rebalance"]),
  symbol: z.string(),
  jurisdiction: z.string().optional(),
  jurisdictionRuleApplied: z.string().optional(),
  washSaleRuleApplicable: z.boolean().optional(),
  holdingPeriodStatus: z.enum(["long_term", "short_term", "exempt", "n/a"]),
  realizedGainUsd: z.number(),
  applicableTaxRatePct: z.number(),
  estimatedTaxDragUsd: z.number(),
  estimatedSlippageBps: z.number(),
  estimatedSlippageUsd: z.number(),
  expenseRatioBps: z.number(),
  annualFeeDragUsd: z.number(),
  totalImmediateFrictionUsd: z.number(),
  immediateFrictionPct: z.number(),
  washSaleWarning: z.string().nullable(),
  summary: z.string(),
});

export type TaxAndCostImpact = z.infer<typeof TaxAndCostImpactSchema>;

export const OpportunityCostAlternativeSchema = z.object({
  id: z.string(),
  label: z.string(),
  category: z.enum(["risk_free_cash", "debt_paydown", "broad_index", "rebalance_trim"]),
  expectedAnnualBenefitPct: z.number(),
  downsideRiskPct: z.number(),
  rationale: z.string(),
  beatsProposedTrade: z.boolean(),
});

export type OpportunityCostAlternative = z.infer<
  typeof OpportunityCostAlternativeSchema
>;

export const DecisionScoreCardSchema = z.object({
  investorName: z.string(),
  symbol: z.string(),
  proposedAmountUsd: z.number(),
  factorScores: z.record(z.string(), z.number()),
  effectiveWeights: z.record(z.string(), z.number()),
  compositeResearchScore: z.number().min(0).max(100),
  researchSignal: z.enum(["Strong", "Constructive", "Neutral", "Weak"]),
  gates: z.array(DecisionGateSchema),
  positionSizing: PositionSizingPlanSchema,
  taxAndCostImpact: TaxAndCostImpactSchema.optional(),
  opportunityCostAlternatives: z.array(OpportunityCostAlternativeSchema).optional(),
  preferredAlternativeSummary: z.string().nullable().optional(),
  finalDecision: z.enum(["Consider", "Hold / Monitor", "No Action", "Avoid"]),
  overrideReason: z.string().nullable(),
  suitabilityFlags: z.array(z.string()),
  postTradeLiquidCashUsd: z.number().optional(),
  postTradeRunwayMonths: z.number(),
  projectedWeightPct: z.number(),
  projectedLookThroughWeightPct: z.number(),
  calibrationNote: z.string(),
});

export type DecisionScoreCard = z.infer<typeof DecisionScoreCardSchema>;
