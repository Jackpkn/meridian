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
  fundamentals: z.number().min(0).default(0.3),
  valuation: z.number().min(0).default(0.25),
  quantitative: z.number().min(0).default(0.2),
  macro: z.number().min(0).default(0.15),
  event: z.number().min(0).default(0.1),
});

export type ScoringWeights = z.infer<typeof ScoringWeightsSchema>;

export const DecisionScoreCardSchema = z.object({
  investorName: z.string(),
  symbol: z.string(),
  proposedAmountUsd: z.number(),
  factorScores: z.record(z.string(), z.number()),
  effectiveWeights: z.record(z.string(), z.number()),
  compositeResearchScore: z.number().min(0).max(100),
  researchSignal: z.enum(["Strong", "Constructive", "Neutral", "Weak"]),
  finalDecision: z.enum(["Consider", "Hold / Monitor", "No Action", "Avoid"]),
  overrideReason: z.string().nullable(),
  suitabilityFlags: z.array(z.string()),
  postTradeRunwayMonths: z.number(),
  projectedWeightPct: z.number(),
  calibrationNote: z.string(),
});

export type DecisionScoreCard = z.infer<typeof DecisionScoreCardSchema>;
