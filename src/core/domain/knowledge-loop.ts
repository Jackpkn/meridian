import { z } from "zod";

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
});

export type ResearchDecision = z.infer<typeof ResearchDecisionSchema>;

export const KnowledgeLoopEvaluationSchema = z.object({
  investorName: z.string(),
  totalDecisions: z.number().int().nonnegative(),
  evaluatedCount: z.number().int().nonnegative(),
  directionalHitRatePct: z.number(),
  meanBrierScore: z.number().nullable(),
  calibrationAssessment: z.string(),
  whatWorked: z.array(z.string()),
  whatFailed: z.array(z.string()),
  decisions: z.array(ResearchDecisionSchema),
});

export type KnowledgeLoopEvaluation = z.infer<typeof KnowledgeLoopEvaluationSchema>;
