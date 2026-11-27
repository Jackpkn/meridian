import { z } from "zod";

export const VerifiedClaimMatchSchema = z.object({
  rawText: z.string(),
  numericValue: z.number(),
  kind: z.enum(["percent", "bps", "currency"]),
  matchedTool: z.string(),
  matchedPath: z.string(),
  matchedValue: z.number(),
});

export type VerifiedClaimMatch = z.infer<typeof VerifiedClaimMatchSchema>;

export const UnverifiedClaimSchema = z.object({
  rawText: z.string(),
  kind: z.enum(["percent", "bps", "currency", "url"]),
  reason: z.string(),
});

export type UnverifiedClaim = z.infer<typeof UnverifiedClaimSchema>;

export const CriticReviewSchema = z.object({
  verdict: z.enum(["sound", "caution", "overstated"]),
  bearCase: z.string(),
  blindSpots: z.array(z.string()),
  invalidationTrigger: z.string(),
  constraintCheckPassed: z.boolean(),
});

export type CriticReview = z.infer<typeof CriticReviewSchema>;

export const VerificationReceiptSchema = z.object({
  status: z.enum(["verified", "partial", "ungrounded"]),
  groundingRatePct: z.number().min(0).max(100),
  totalClaimsChecked: z.number().int().nonnegative(),
  verifiedCount: z.number().int().nonnegative(),
  verifiedMatches: z.array(VerifiedClaimMatchSchema),
  unverifiedClaims: z.array(UnverifiedClaimSchema),
  primarySourceUrls: z.array(z.string()),
  dataQualityWarnings: z.array(z.string()),
  criticReview: CriticReviewSchema.nullable().default(null),
  checkedAt: z.string(),
});

export type VerificationReceipt = z.infer<typeof VerificationReceiptSchema>;
