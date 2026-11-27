import type { InvestorProfile } from "../domain/investor";
import type { MarketMoveWindow } from "../domain/market";
import { LookThroughExposureService } from "./lookthrough-exposure.service";
import { SuitabilityService } from "./suitability.service";

export interface UniverseInstrument {
  symbol: string;
  name: string;
  assetClass: string;
  role: "income" | "inflation_hedge" | "core_equity" | "growth_equity" | "defensive_hedge" | "digital_asset";
  expenseRatioBps: number;
  typicalVolPct: number;
  indicativeYieldPct: number;
  liquidityTier: "tier1_institutional" | "tier2_liquid";
}

export interface ScreenedCandidate {
  symbol: string;
  name: string;
  assetClass: string;
  role: UniverseInstrument["role"];
  expenseRatioBps: number;
  indicativeYieldPct: number;
  liveReturn30dPct: number | null;
  liveDrawdownPct: number | null;
  alreadyHeldWeightPct: number;
  fitScore: number;
  whySuitable: string;
}

export interface UniverseScreenReport {
  investorName: string;
  riskProfile: string;
  horizon: string;
  objectiveFilter: string;
  screenedUniverseSize: number;
  eligibleCount: number;
  excludedCount: number;
  topCandidates: ScreenedCandidate[];
  excludedSummary: Array<{ symbol: string; reason: string }>;
  methodologyNote: string;
}

/**
 * Curated liquid multi-asset institutional universe (zero-penny-stock, zero-illiquid-altcoin).
 * Screened dynamically against each investor's exclusions, caps, look-through exposure, and goals.
 */
export const INSTITUTIONAL_UNIVERSE: UniverseInstrument[] = [
  { symbol: "SGOV", name: "iShares 0-3 Month Treasury Bond ETF", assetClass: "Fixed Income", role: "income", expenseRatioBps: 9, typicalVolPct: 1, indicativeYieldPct: 4.4, liquidityTier: "tier1_institutional" },
  { symbol: "SHV", name: "iShares Short Treasury Bond ETF", assetClass: "Fixed Income", role: "income", expenseRatioBps: 15, typicalVolPct: 1.5, indicativeYieldPct: 4.3, liquidityTier: "tier1_institutional" },
  { symbol: "SCHP", name: "Schwab U.S. TIPS ETF", assetClass: "Inflation-Linked", role: "inflation_hedge", expenseRatioBps: 3, typicalVolPct: 6, indicativeYieldPct: 4.1, liquidityTier: "tier1_institutional" },
  { symbol: "VTIP", name: "Vanguard Short-Term Inflation-Protected Securities ETF", assetClass: "Inflation-Linked", role: "inflation_hedge", expenseRatioBps: 4, typicalVolPct: 3.5, indicativeYieldPct: 4.2, liquidityTier: "tier1_institutional" },
  { symbol: "VTEB", name: "Vanguard Tax-Exempt Bond ETF", assetClass: "Fixed Income", role: "income", expenseRatioBps: 5, typicalVolPct: 5.5, indicativeYieldPct: 3.6, liquidityTier: "tier1_institutional" },
  { symbol: "AGG", name: "iShares Core U.S. Aggregate Bond ETF", assetClass: "Fixed Income", role: "income", expenseRatioBps: 3, typicalVolPct: 6.5, indicativeYieldPct: 4.5, liquidityTier: "tier1_institutional" },
  { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "US Equity", role: "core_equity", expenseRatioBps: 3, typicalVolPct: 16, indicativeYieldPct: 1.3, liquidityTier: "tier1_institutional" },
  { symbol: "VTI", name: "Vanguard Total Stock Market ETF", assetClass: "US Equity", role: "core_equity", expenseRatioBps: 3, typicalVolPct: 16.5, indicativeYieldPct: 1.3, liquidityTier: "tier1_institutional" },
  { symbol: "SCHD", name: "Schwab U.S. Dividend Equity ETF", assetClass: "US Equity", role: "income", expenseRatioBps: 6, typicalVolPct: 13.5, indicativeYieldPct: 3.5, liquidityTier: "tier1_institutional" },
  { symbol: "VXUS", name: "Vanguard Total International Stock ETF", assetClass: "International Equity", role: "core_equity", expenseRatioBps: 7, typicalVolPct: 17, indicativeYieldPct: 3.0, liquidityTier: "tier1_institutional" },
  { symbol: "QQQM", name: "Invesco NASDAQ 100 ETF", assetClass: "US Equity", role: "growth_equity", expenseRatioBps: 15, typicalVolPct: 22, indicativeYieldPct: 0.6, liquidityTier: "tier1_institutional" },
  { symbol: "SMH", name: "VanEck Semiconductor ETF", assetClass: "US Equity", role: "growth_equity", expenseRatioBps: 35, typicalVolPct: 32, indicativeYieldPct: 0.5, liquidityTier: "tier1_institutional" },
  { symbol: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", role: "defensive_hedge", expenseRatioBps: 40, typicalVolPct: 15, indicativeYieldPct: 0, liquidityTier: "tier1_institutional" },
  { symbol: "IAU", name: "iShares Gold Trust", assetClass: "Commodities", role: "defensive_hedge", expenseRatioBps: 25, typicalVolPct: 15, indicativeYieldPct: 0, liquidityTier: "tier1_institutional" },
  { symbol: "MSFT", name: "Microsoft Corp", assetClass: "Single Stock", role: "growth_equity", expenseRatioBps: 0, typicalVolPct: 24, indicativeYieldPct: 0.7, liquidityTier: "tier1_institutional" },
  { symbol: "AAPL", name: "Apple Inc", assetClass: "Single Stock", role: "core_equity", expenseRatioBps: 0, typicalVolPct: 23, indicativeYieldPct: 0.5, liquidityTier: "tier1_institutional" },
  { symbol: "NVDA", name: "NVIDIA Corp", assetClass: "Single Stock", role: "growth_equity", expenseRatioBps: 0, typicalVolPct: 45, indicativeYieldPct: 0.03, liquidityTier: "tier1_institutional" },
  { symbol: "BRK-B", name: "Berkshire Hathaway Inc Class B", assetClass: "Single Stock", role: "core_equity", expenseRatioBps: 0, typicalVolPct: 17, indicativeYieldPct: 0, liquidityTier: "tier1_institutional" },
  { symbol: "BTC", name: "Bitcoin Spot", assetClass: "Digital Assets", role: "digital_asset", expenseRatioBps: 0, typicalVolPct: 55, indicativeYieldPct: 0, liquidityTier: "tier2_liquid" },
  { symbol: "ETH", name: "Ethereum Spot", assetClass: "Digital Assets", role: "digital_asset", expenseRatioBps: 0, typicalVolPct: 65, indicativeYieldPct: 0, liquidityTier: "tier2_liquid" },
];

/**
 * Pure Domain Mandate-Filtered Investment Universe Screener (Zero I/O):
 * Proactively discovers suitable candidates across stocks, ETFs, Treasuries/TIPS,
 * commodities, and digital assets — strictly filtering out excluded asset classes,
 * cap-breached sleeves, and horizon-mismatched volatility before ranking by fit.
 */
export class UniverseScreenerService {
  constructor(
    private readonly suitability = new SuitabilityService(),
    private readonly lookThrough = new LookThroughExposureService()
  ) {}

  screen(params: {
    profile: InvestorProfile;
    objective?: "all" | "income" | "inflation_hedge" | "core_equity" | "growth_equity" | "defensive_hedge" | "digital_asset";
    liveWindows?: Record<string, MarketMoveWindow>;
    maxResults?: number;
  }): UniverseScreenReport {
    const { profile, objective = "all", liveWindows = {}, maxResults = 6 } = params;
    const cashFlow = this.suitability.computeCashFlow(profile);
    const lt = this.lookThrough.analyze(profile, cashFlow);
    const isConservative = /conserv|preserv/i.test(profile.riskProfile);
    const isShortHorizon = /short|0-2|1-2|<2/i.test(profile.horizon);

    const currentCommodPct = profile.portfolio.holdings
      .filter((h) => /commod/i.test(h.assetClass))
      .reduce((s, h) => s + h.weightPct, 0);
    const currentCryptoPct = profile.portfolio.holdings
      .filter((h) => /crypto|digital/i.test(h.assetClass))
      .reduce((s, h) => s + h.weightPct, 0);

    const candidates: ScreenedCandidate[] = [];
    const excludedSummary: Array<{ symbol: string; reason: string }> = [];

    for (const inst of INSTITUTIONAL_UNIVERSE) {
      if (objective !== "all" && inst.role !== objective) continue;

      const evalCheck = this.suitability.evaluateAllocation(profile, {
        symbol: inst.symbol,
        assetClass: inst.assetClass,
        proposedAmountUsd: Math.min(25000, Math.max(5000, profile.portfolio.totalValue * 0.03)),
      });

      if (evalCheck.recommendedAction === "Avoid") {
        excludedSummary.push({
          symbol: inst.symbol,
          reason: evalCheck.warnings[0] || "Violates hard exclusion",
        });
        continue;
      }

      if (inst.assetClass === "Digital Assets" && currentCryptoPct >= profile.constraints.maxCryptoPct) {
        excludedSummary.push({
          symbol: inst.symbol,
          reason: `Digital assets cap (${profile.constraints.maxCryptoPct}%) already reached.`,
        });
        continue;
      }

      if (inst.assetClass === "Commodities" && currentCommodPct >= profile.constraints.maxCommoditiesPct) {
        excludedSummary.push({
          symbol: inst.symbol,
          reason: `Commodities cap (${profile.constraints.maxCommoditiesPct}%) already reached.`,
        });
        continue;
      }

      const ltIssuer = lt.issuerExposures.find(
        (i) => i.symbol.toUpperCase() === inst.symbol.toUpperCase()
      );
      if (
        inst.assetClass === "Single Stock" &&
        ltIssuer &&
        ltIssuer.totalWeightPct >= profile.constraints.maxSingleStockPct
      ) {
        excludedSummary.push({
          symbol: inst.symbol,
          reason: `Look-through exposure (${ltIssuer.totalWeightPct}%) already at/above ${profile.constraints.maxSingleStockPct}% single-stock cap.`,
        });
        continue;
      }

      if ((isConservative || isShortHorizon) && inst.typicalVolPct >= 28) {
        excludedSummary.push({
          symbol: inst.symbol,
          reason: `Volatility (~${inst.typicalVolPct}% ann.) unsuitable for ${profile.riskProfile} / ${profile.horizon}.`,
        });
        continue;
      }

      const held = profile.portfolio.holdings.find(
        (h) => h.symbol.toUpperCase() === inst.symbol.toUpperCase()
      );
      const heldPct = held?.weightPct ?? 0;
      const win = liveWindows[inst.symbol.toUpperCase()];

      // Score by mandate fit, low cost, diversification benefit (under-owned sleeve), and yield
      let fitScore = 60;
      if (isConservative) {
        if (inst.role === "income" || inst.role === "inflation_hedge") fitScore += 22;
        if (inst.role === "defensive_hedge") fitScore += 10;
        if (inst.typicalVolPct <= 10) fitScore += 8;
      } else {
        if (inst.role === "core_equity" || inst.role === "growth_equity") fitScore += 16;
        if (inst.role === "defensive_hedge" || inst.role === "income") fitScore += 8;
      }
      if (inst.expenseRatioBps <= 10) fitScore += 8;
      if (heldPct === 0) fitScore += 7; // Diversification bonus for unheld asset
      if (inst.indicativeYieldPct >= 3.5) fitScore += 5;
      if (win && win.returnPct <= -5 && win.returnPct >= -18) fitScore += 5; // Constructive pullback zone
      fitScore = Math.min(98, Math.max(20, Math.round(fitScore)));

      const reasons: string[] = [];
      if (heldPct === 0) reasons.push("adds new diversification sleeve");
      else reasons.push(`currently ${heldPct}% of portfolio`);
      if (inst.expenseRatioBps > 0) reasons.push(`low ${inst.expenseRatioBps} bps ER`);
      if (inst.indicativeYieldPct >= 3) reasons.push(`~${inst.indicativeYieldPct}% indicative yield`);
      if (win) reasons.push(`live 30D ${win.returnPct >= 0 ? "+" : ""}${win.returnPct}%`);

      candidates.push({
        symbol: inst.symbol,
        name: inst.name,
        assetClass: inst.assetClass,
        role: inst.role,
        expenseRatioBps: inst.expenseRatioBps,
        indicativeYieldPct: inst.indicativeYieldPct,
        liveReturn30dPct: win?.returnPct ?? null,
        liveDrawdownPct: win?.peakToTroughPct ?? null,
        alreadyHeldWeightPct: heldPct,
        fitScore,
        whySuitable: `Passes ${profile.displayName}'s exclusions & caps; ${reasons.join(", ")}.`,
      });
    }

    candidates.sort((a, b) => b.fitScore - a.fitScore);

    return {
      investorName: profile.displayName,
      riskProfile: profile.riskProfile,
      horizon: profile.horizon,
      objectiveFilter: objective,
      screenedUniverseSize: INSTITUTIONAL_UNIVERSE.length,
      eligibleCount: candidates.length,
      excludedCount: excludedSummary.length,
      topCandidates: candidates.slice(0, maxResults),
      excludedSummary: excludedSummary.slice(0, 10),
      methodologyNote:
        "Screened liquid institutional universe strictly against investor exclusions, ETF look-through single-stock caps, sleeve limits, and horizon volatility before ranking.",
    };
  }
}
