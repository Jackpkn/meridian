import { z } from "zod";
import { SourceAuthoritySchema, TemporalRelationSchema } from "./market";

export const ClaimTypeSchema = z.enum([
  "empirical_data",
  "policy_or_filing",
  "flow_or_positioning",
  "opinion_commentary",
]);

export type ClaimType = z.infer<typeof ClaimTypeSchema>;

export const ClaimDirectionSchema = z.enum(["up", "down", "flat", "uncertain"]);
export type ClaimDirection = z.infer<typeof ClaimDirectionSchema>;

export const AtomicClaimSchema = z.object({
  claimId: z.string(),
  lineageId: z.string(),
  sourceUrl: z.string(),
  authority: SourceAuthoritySchema,
  temporalRelation: TemporalRelationSchema,
  subject: z.string(),
  direction: ClaimDirectionSchema,
  claimType: ClaimTypeSchema,
  statement: z.string(),
  extractedNumbers: z.array(z.string()),
});

export type AtomicClaim = z.infer<typeof AtomicClaimSchema>;

export const EvidenceConflictSchema = z.object({
  conflictId: z.string(),
  subject: z.string(),
  upClaims: z.array(
    z.object({
      claimId: z.string(),
      lineageId: z.string(),
      authority: SourceAuthoritySchema,
      statement: z.string(),
    })
  ),
  downClaims: z.array(
    z.object({
      claimId: z.string(),
      lineageId: z.string(),
      authority: SourceAuthoritySchema,
      statement: z.string(),
    })
  ),
  resolutionGuidance: z.string(),
});

export type EvidenceConflict = z.infer<typeof EvidenceConflictSchema>;

export const LineageScoreSchema = z.object({
  reliabilityScore: z.number().min(0).max(100),
  relevanceScore: z.number().min(0).max(100),
  compositeScore: z.number().min(0).max(100),
});

export type LineageScore = z.infer<typeof LineageScoreSchema>;

export const QuantSandboxResultSchema = z.object({
  hypothesis: z.string(),
  inputsLoaded: z.object({
    priceSymbols: z.array(z.string()),
    macroSeries: z.array(z.string()),
    investorIncluded: z.boolean(),
  }),
  result: z.unknown(),
  executionMs: z.number().nonnegative(),
  verificationNote: z.string(),
});

export type QuantSandboxResult = z.infer<typeof QuantSandboxResultSchema>;
