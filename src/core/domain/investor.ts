import { z } from "zod";

export const DataProvenanceSchema = z.object({
  source: z
    .enum([
      "self_reported",
      "broker_csv",
      "alpaca_api",
      "paper_ledger",
      "advisor_verified",
    ])
    .default("self_reported"),
  confirmedAt: z.string().optional(),
  note: z.string().optional(),
});

export const HoldingSchema = z.object({
  symbol: z.string().min(1),
  name: z.string().min(1),
  assetClass: z.string().min(1),
  marketValue: z.number().nonnegative(),
  weightPct: z.number().min(0).max(100),
  /** Optional unit/share count for live mark-to-market valuation. */
  shares: z.number().nonnegative().optional(),
  /** Optional total acquisition cost basis in base currency for unrealized P&L & Layer 9 tax modeling. */
  costBasisUsd: z.number().nonnegative().optional(),
  /** Optional ISO acquisition date (YYYY-MM-DD) for STCG (<365d) vs LTCG (>=365d) determination. */
  acquiredAt: z.string().optional(),
  /** Optional annual ETF/fund expense ratio in basis points (e.g. 9 = 0.09%). */
  expenseRatioBps: z.number().min(0).max(500).optional(),
  /** Tracks whether this holding came from broker sync, paper ledger, or self-reported entry. */
  provenance: DataProvenanceSchema.optional(),
});

export const RecentLossSaleSchema = z.object({
  symbol: z.string().min(1),
  soldAt: z.string().min(1),
  lossUsd: z.number().nonnegative(),
});

export const TaxProfileSchema = z.object({
  filingJurisdiction: z.string().default("US"),
  shortTermCapGainsPct: z.number().min(0).max(60).default(32),
  longTermCapGainsPct: z.number().min(0).max(40).default(15),
  recentLossSales: z.array(RecentLossSaleSchema).default([]),
});

export const LiabilitySchema = z.object({
  name: z.string().min(1),
  balance: z.number().nonnegative(),
  aprPct: z.number().min(0),
  monthlyPayment: z.number().nonnegative(),
});

export const InvestorConstraintsSchema = z.object({
  minEmergencyRunwayMonths: z.number().min(0).default(6),
  maxSingleStockPct: z.number().min(0).max(100),
  maxCommoditiesPct: z.number().min(0).max(100),
  maxCryptoPct: z.number().min(0).max(100),
  exclusions: z.array(z.string()),
});

export const InvestorProfileSchema = z.object({
  investorId: z.string().min(1),
  slug: z.string().min(1),
  displayName: z.string().min(1),
  mandate: z.string().min(1),
  jurisdiction: z.string().min(1),
  baseCurrency: z.string().default("USD"),
  asOf: z.string().min(1),
  riskProfile: z.string().min(1),
  horizon: z.string().min(1),
  income: z.object({
    monthlyNetIncome: z.number().nonnegative(),
    sources: z.array(
      z.object({
        label: z.string(),
        monthlyAmount: z.number().nonnegative(),
        stability: z.string(),
      })
    ),
  }),
  outflows: z.object({
    essentialLiving: z.number().nonnegative(),
    debtAndMortgage: z.number().nonnegative(),
    householdAndEducation: z.number().nonnegative(),
    recurringSubscriptions: z.number().nonnegative(),
    plannedGoalSavings: z.number().nonnegative(),
  }),
  liabilities: z.array(LiabilitySchema),
  portfolio: z.object({
    totalValue: z.number().nonnegative(),
    liquidCash: z.number().nonnegative(),
    holdings: z.array(HoldingSchema),
  }),
  constraints: InvestorConstraintsSchema,
  taxProfile: TaxProfileSchema.optional(),
  dataProvenance: DataProvenanceSchema.optional(),
  nextReviewTrigger: z.string(),
});

export const CreateInvestorInputSchema = z.object({
  displayName: z.string().min(2).max(80),
  mandate: z.string().min(3).max(180),
  jurisdiction: z.string().min(2).max(40).default("US"),
  baseCurrency: z.string().min(3).max(8).default("USD"),
  riskProfile: z.string().min(2).max(60),
  horizon: z.string().min(2).max(60),
  monthlyNetIncome: z.number().nonnegative(),
  essentialLiving: z.number().nonnegative(),
  debtAndMortgage: z.number().nonnegative().default(0),
  householdAndEducation: z.number().nonnegative().default(0),
  recurringSubscriptions: z.number().nonnegative().default(0),
  plannedGoalSavings: z.number().nonnegative().default(0),
  liquidCash: z.number().nonnegative(),
  holdings: z.array(
    z.object({
      symbol: z.string().min(1),
      name: z.string().min(1),
      assetClass: z.string().min(1),
      marketValue: z.number().nonnegative(),
      shares: z.number().nonnegative().optional(),
      costBasisUsd: z.number().nonnegative().optional(),
      acquiredAt: z.string().optional(),
      expenseRatioBps: z.number().min(0).max(500).optional(),
    })
  ),
  liabilities: z.array(LiabilitySchema).default([]),
  constraints: InvestorConstraintsSchema,
  taxProfile: TaxProfileSchema.optional(),
  nextReviewTrigger: z.string().min(3).max(300),
  goalsSummary: z.string().max(1000).optional(),
});

export type Holding = z.infer<typeof HoldingSchema>;
export type RecentLossSale = z.infer<typeof RecentLossSaleSchema>;
export type TaxProfile = z.infer<typeof TaxProfileSchema>;
export type Liability = z.infer<typeof LiabilitySchema>;
export type InvestorConstraints = z.infer<typeof InvestorConstraintsSchema>;
export type InvestorProfile = z.infer<typeof InvestorProfileSchema>;
export type CreateInvestorInput = z.infer<typeof CreateInvestorInputSchema>;

export interface CashFlowCapacity {
  monthlyNetIncome: number;
  essentialMonthlyOutflows: number;
  totalMonthlyOutflows: number;
  monthlyInvestableSurplus: number;
  emergencyReserves: number;
  emergencyRunwayMonths: number;
}

export interface InvestorWorkspaceFile {
  name: string;
  path: string;
  sizeBytes: number;
  updatedAt: string;
  kind: "skills" | "profile" | "research" | "upload";
}

export interface InvestorContext {
  profile: InvestorProfile;
  cashFlow: CashFlowCapacity;
  globalRules: string;
  investorProfileMarkdown: string;
  skillsMarkdown: string;
  preferencesMarkdown: string;
  goalsMarkdown: string;
  livingMemoryMarkdown: string;
  periodLogMarkdown: string;
  sessionNotesMarkdown: string;
  files: InvestorWorkspaceFile[];
}
