import { z } from "zod";

export const SuitabilityCheckInputSchema = z.object({
  symbol: z.string().min(1),
  assetClass: z.string().optional(),
  proposedAmountUsd: z.number().nonnegative(),
});

export type SuitabilityCheckInput = z.infer<typeof SuitabilityCheckInputSchema>;

export interface SuitabilityResult {
  investorName: string;
  symbol: string;
  assetClass: string;
  proposedAmountUsd: number;
  currentHoldingValueUsd: number;
  projectedWeightPct: number;
  postTradeLiquidCashUsd: number;
  postTradeRunwayMonths: number;
  suitable: boolean;
  warnings: string[];
  recommendedAction: "Consider" | "Reduce" | "Avoid" | "No Action";
}

export interface SourceRecord {
  id: string;
  publisher: string;
  authority: "primary_official" | "exchange_filing" | "reputable_secondary";
  canonicalUrl: string;
  contentHash: string;
  lineageClusterId: string;
  publishedAt: string;
}

export interface EvidenceClaim {
  id: string;
  entityId: string;
  claimText: string;
  claimType: "macro" | "micro" | "flow" | "event" | "contradiction";
  sourceId: string;
  sourceLineageId: string;
  verificationStatus: "verified_primary" | "corroborated" | "unverified";
  relevanceScore: number;
}

export interface GraphEdge {
  sourceEntity: string;
  targetEntity: string;
  graphType: "economic" | "quantitative" | "event";
  mechanism: string;
  strength?: number;
  windowSessions?: number;
  validated: boolean;
}

export const PlaybookCategorySchema = z.enum([
  "Market Root-Cause",
  "Portfolio & Risk",
  "Suitability & Sizing",
  "Macro & Cross-Asset",
  "Cash-Flow & Liquidity",
]);

export type PlaybookCategory = z.infer<typeof PlaybookCategorySchema>;

export const CreatePlaybookSchema = z.object({
  title: z.string().min(3).max(120),
  category: PlaybookCategorySchema,
  description: z.string().min(5).max(400),
  template: z.string().min(10).max(4000),
});

export interface Playbook {
  id: string;
  title: string;
  category: PlaybookCategory;
  description: string;
  template: string;
  updatedAt: string;
}
