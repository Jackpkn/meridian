import { z } from "zod";

export const ProcessOutcomeQuadrantSchema = z.enum([
  "good_process_good_outcome",
  "good_process_bad_luck",
  "bad_process_lucky_outcome",
  "bad_process_bad_outcome",
]);

export type ProcessOutcomeQuadrant = z.infer<typeof ProcessOutcomeQuadrantSchema>;

export const ResearchDecisionSchema = z.object({
  decisionId: z.string(),
  investorId: z.string(),
  investorSlug: z.string(),
  symbol: z.string(),
  action: z.enum(["Consider", "Hold / Monitor", "No Action", "Avoid"]),
  expectedDirection: z.enum(["up", "down", "neutral"]),
  confidence: z.number().min(0).max(1),
  entryPrice: z.number().positive(),
  horizonDays: z.number().int().positive(),
  thesis: z.string(),
  keyDrivers: z.array(z.string()),
  invalidationCondition: z.string(),
  weightsUsed: z.record(z.string(), z.number()).optional(),
  evidenceLineageIds: z.array(z.string()).default([]),
  createdAt: z.string(),
  outcomeStatus: z.enum(["open", "correct", "incorrect", "invalidated"]).default("open"),
  evaluatedAt: z.string().nullable().default(null),
  realizedPrice: z.number().nullable().default(null),
  realizedReturnPct: z.number().nullable().default(null),
  brierScore: z.number().nullable().default(null),
  userFeedback: z.string().nullable().default(null),
  /** Benchmark-relative and Process-vs-Outcome fields (eliminating resulting bias). */
  benchmarkSymbol: z.string().optional(),
  benchmarkReturnPct: z.number().nullable().optional(),
  excessReturnPct: z.number().nullable().optional(),
  processQualityScore: z.number().min(0).max(100).optional(),
  quadrant: ProcessOutcomeQuadrantSchema.nullable().optional(),
  reviewDueAt: z.string().optional(),
  invalidationStatus: z.enum(["intact", "review_due", "tripped"]).optional(),
});

export type ResearchDecision = z.infer<typeof ResearchDecisionSchema>;

export const ProcessVsOutcomeSummarySchema = z.object({
  meanProcessQualityScore: z.number().nullable(),
  goodProcessGoodOutcome: z.number().int().nonnegative(),
  goodProcessBadLuck: z.number().int().nonnegative(),
  badProcessLuckyOutcome: z.number().int().nonnegative(),
  badProcessBadOutcome: z.number().int().nonnegative(),
});

export type ProcessVsOutcomeSummary = z.infer<typeof ProcessVsOutcomeSummarySchema>;

export const KnowledgeLoopEvaluationSchema = z.object({
  investorName: z.string(),
  totalDecisions: z.number().int().nonnegative(),
  evaluatedCount: z.number().int().nonnegative(),
  directionalHitRatePct: z.number(),
  meanBrierScore: z.number().nullable(),
  processVsOutcome: ProcessVsOutcomeSummarySchema.optional(),
  calibrationAssessment: z.string(),
  whatWorked: z.array(z.string()),
  whatFailed: z.array(z.string()),
  decisions: z.array(ResearchDecisionSchema),
});

export type KnowledgeLoopEvaluation = z.infer<typeof KnowledgeLoopEvaluationSchema>;
