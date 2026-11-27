import { z } from "zod";

export const HoldingSchema = z.object({
  symbol: z.string().min(1),
  name: z.string().min(1),
  assetClass: z.string().min(1),
  marketValue: z.number().nonnegative(),
  weightPct: z.number().min(0).max(100),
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
  nextReviewTrigger: z.string(),
});

export type Holding = z.infer<typeof HoldingSchema>;
export type Liability = z.infer<typeof LiabilitySchema>;
export type InvestorConstraints = z.infer<typeof InvestorConstraintsSchema>;
export type InvestorProfile = z.infer<typeof InvestorProfileSchema>;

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
