import { z } from "zod";

export const RunSnapshotSchema = z.object({
  snapshotId: z.string(),
  runId: z.string(),
  threadId: z.string(),
  investorId: z.string(),
  investorName: z.string(),
  question: z.string(),
  researchTimestamp: z.string(),
  marketDataAsOf: z.string().nullable(),
  investorProfileAsOf: z.string(),
  modelProvider: z.string(),
  promptHash: z.string(),
  toolsExecuted: z.array(z.string()),
  sourceUrls: z.array(z.string()),
  verificationStatus: z.enum(["verified", "partial", "ungrounded"]),
  groundingRatePct: z.number().min(0).max(100),
  unverifiedCount: z.number().int().nonnegative(),
  criticVerdict: z.enum(["sound", "caution", "overstated"]).nullable(),
  dataQualityWarnings: z.array(z.string()),
  answerExcerpt: z.string(),
});

export type RunSnapshot = z.infer<typeof RunSnapshotSchema>;
