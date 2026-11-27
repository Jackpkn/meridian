import { z } from "zod";

export const AssetCategorySchema = z.enum([
  "gold_commodity",
  "crypto",
  "forex",
  "equity",
  "bond_rates",
  "macro_index",
]);

export type AssetCategory = z.infer<typeof AssetCategorySchema>;

export const CryptoDerivativesSnapshotSchema = z.object({
  symbol: z.string(),
  pair: z.string(),
  provider: z.string(),
  asOf: z.string(),
  latestFundingRatePct: z.number(),
  avgFundingRate7dPct: z.number(),
  annualizedFundingPct: z.number(),
  openInterestContracts: z.number(),
  openInterestUsd: z.number(),
  openInterestChangeWindowPct: z.number(),
  longShortAccountRatio: z.number().nullable(),
  positioningSignal: z.enum([
    "long_liquidation_cascade",
    "short_squeeze",
    "crowded_longs",
    "crowded_shorts",
    "neutral",
  ]),
  summary: z.string(),
});

export type CryptoDerivativesSnapshot = z.infer<
  typeof CryptoDerivativesSnapshotSchema
>;

export const SecFilingItemSchema = z.object({
  form: z.string(),
  filingDate: z.string(),
  reportDate: z.string().nullable(),
  accessionNumber: z.string(),
  description: z.string(),
  url: z.string(),
});

export type SecFilingItem = z.infer<typeof SecFilingItemSchema>;

export const SecFilingsSnapshotSchema = z.object({
  ticker: z.string(),
  cik: z.string(),
  companyName: z.string(),
  sicDescription: z.string(),
  lookbackDays: z.number().int().positive(),
  material8KCount: z.number().int().nonnegative(),
  insiderForm4Count: z.number().int().nonnegative(),
  recentFilings: z.array(SecFilingItemSchema),
  sourceUrl: z.string(),
});

export type SecFilingsSnapshot = z.infer<typeof SecFilingsSnapshotSchema>;

export const EconomicLinkSchema = z.object({
  symbol: z.string(),
  label: z.string(),
  category: AssetCategorySchema,
  relationType: z.enum(["direct", "indirect_second_order"]),
  expectedSign: z.enum(["positive", "negative", "regime_dependent"]),
  mechanism: z.string(),
});

export type EconomicLink = z.infer<typeof EconomicLinkSchema>;

export const CrossAssetSignalSchema = z.object({
  symbol: z.string(),
  label: z.string(),
  category: AssetCategorySchema,
  relationType: z.enum([
    "direct",
    "indirect_second_order",
    "discovered_statistical",
  ]),
  economicMechanism: z.string(),
  windowReturnPct: z.number(),
  sameDayCorrelation: z.number(),
  driverLeadsBy1DayCorr: z.number(),
  targetLeadsBy1DayCorr: z.number(),
  leadLagNote: z.string(),
  pValue: z.number(),
  fdrAdjustedPValue: z.number(),
  statisticallySignificant: z.boolean(),
  alignedObservations: z.number().int().nonnegative(),
  divergenceFlag: z.string().nullable(),
});

export type CrossAssetSignal = z.infer<typeof CrossAssetSignalSchema>;

export const CrossAssetDiscoveryReportSchema = z.object({
  targetSymbol: z.string(),
  targetCategory: AssetCategorySchema,
  windowStart: z.string(),
  windowEnd: z.string(),
  targetWindowReturnPct: z.number(),
  scannedCandidatesCount: z.number().int().nonnegative(),
  directDrivers: z.array(CrossAssetSignalSchema),
  indirectDrivers: z.array(CrossAssetSignalSchema),
  discoveredStatisticalLinks: z.array(CrossAssetSignalSchema),
  recommendedFredSeries: z.array(z.string()),
  caveat: z.string(),
});

export type CrossAssetDiscoveryReport = z.infer<
  typeof CrossAssetDiscoveryReportSchema
>;
