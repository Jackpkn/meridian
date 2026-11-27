import type { CashFlowCapacity, InvestorProfile } from "../domain/investor";
import type {
  SuitabilityCheckInput,
  SuitabilityResult,
} from "../domain/intelligence";
import type { MarketImpactResult } from "../domain/market";

const CRYPTO_SYMBOLS = new Set(["BTC", "ETH", "SOL", "IBIT", "FBTC", "ETHA"]);
const COMMODITY_SYMBOLS = new Set(["GLD", "IAU", "XAU", "SLV", "SGOL", "GOLD", "GC=F"]);
const GOLD_EQUIVALENTS = new Set(["GLD", "IAU", "XAU", "SGOL", "GOLD", "GC=F"]);

/**
 * Pure domain service for deterministic investor cash-flow and allocation suitability math.
 * Zero I/O — fully unit-testable.
 */
export class SuitabilityService {
  computeCashFlow(profile: InvestorProfile): CashFlowCapacity {
    const { outflows, income, portfolio } = profile;
    const essentialMonthlyOutflows =
      outflows.essentialLiving +
      outflows.debtAndMortgage +
      outflows.householdAndEducation +
      outflows.recurringSubscriptions;

    const totalMonthlyOutflows =
      essentialMonthlyOutflows + outflows.plannedGoalSavings;
    const monthlyInvestableSurplus =
      income.monthlyNetIncome - totalMonthlyOutflows;
    const emergencyRunwayMonths = Number(
      (
        portfolio.liquidCash / Math.max(1, essentialMonthlyOutflows)
      ).toFixed(1)
    );

    return {
      monthlyNetIncome: income.monthlyNetIncome,
      essentialMonthlyOutflows,
      totalMonthlyOutflows,
      monthlyInvestableSurplus,
      emergencyReserves: portfolio.liquidCash,
      emergencyRunwayMonths,
    };
  }

  evaluateAllocation(
    profile: InvestorProfile,
    input: SuitabilityCheckInput
  ): SuitabilityResult {
    const symbol = input.symbol.trim().toUpperCase();
    const existing = profile.portfolio.holdings.find(
      (h) => h.symbol.toUpperCase() === symbol
    );
    const assetClass =
      input.assetClass?.trim() || existing?.assetClass || this.inferAssetClass(symbol);

    const cashFlow = this.computeCashFlow(profile);
    const currentValue = existing?.marketValue ?? 0;
    const totalValue = Math.max(1, profile.portfolio.totalValue);
    const projectedWeightPct = Number(
      (((currentValue + input.proposedAmountUsd) / totalValue) * 100).toFixed(2)
    );

    const lowerClass = assetClass.toLowerCase();
    const isCrypto =
      lowerClass.includes("crypto") ||
      lowerClass.includes("digital") ||
      CRYPTO_SYMBOLS.has(symbol);
    const isCommodity =
      lowerClass.includes("commod") || COMMODITY_SYMBOLS.has(symbol);
    const isSingleStock = !isCrypto && !isCommodity && lowerClass.includes("single");

    const warnings: string[] = [];

    const matchedExclusion = profile.constraints.exclusions.find((ex) => {
      const rule = ex.toLowerCase();
      return (
        (isCrypto && rule.includes("crypto")) ||
        symbol.toLowerCase().includes(rule) ||
        lowerClass.includes(rule)
      );
    });
    if (matchedExclusion) {
      warnings.push(`Hard exclusion triggered: "${matchedExclusion}".`);
    }

    if (isCrypto) {
      const currentCrypto = profile.portfolio.holdings
        .filter((h) => {
          const lc = h.assetClass.toLowerCase();
          return (
            lc.includes("digital") ||
            lc.includes("crypto") ||
            CRYPTO_SYMBOLS.has(h.symbol.toUpperCase())
          );
        })
        .reduce((sum, h) => sum + h.marketValue, 0);
      const projectedCryptoPct = Number(
        (((currentCrypto + input.proposedAmountUsd) / totalValue) * 100).toFixed(2)
      );
      if (projectedCryptoPct > profile.constraints.maxCryptoPct) {
        warnings.push(
          `Projected digital-asset sleeve allocation (${projectedCryptoPct}%) exceeds max cap (${profile.constraints.maxCryptoPct}%).`
        );
      }
    }

    if (isCommodity) {
      const currentCommodities = profile.portfolio.holdings
        .filter((h) => {
          const lc = h.assetClass.toLowerCase();
          return (
            lc.includes("commod") ||
            lc.includes("gold") ||
            lc.includes("precious") ||
            COMMODITY_SYMBOLS.has(h.symbol.toUpperCase())
          );
        })
        .reduce((sum, h) => sum + h.marketValue, 0);
      const projectedCommoditiesPct = Number(
        (((currentCommodities + input.proposedAmountUsd) / totalValue) * 100).toFixed(2)
      );
      if (projectedCommoditiesPct > profile.constraints.maxCommoditiesPct) {
        warnings.push(
          `Projected commodities sleeve weight (${projectedCommoditiesPct}%) exceeds max cap (${profile.constraints.maxCommoditiesPct}%).`
        );
      }
    }

    if (isSingleStock && projectedWeightPct > profile.constraints.maxSingleStockPct) {
      warnings.push(
        `Projected single-stock weight (${projectedWeightPct}%) exceeds max cap (${profile.constraints.maxSingleStockPct}%).`
      );
    }

    const postTradeLiquidCashUsd =
      profile.portfolio.liquidCash - input.proposedAmountUsd;
    const postTradeRunwayMonths = Number(
      (
        postTradeLiquidCashUsd / Math.max(1, cashFlow.essentialMonthlyOutflows)
      ).toFixed(1)
    );
    if (postTradeRunwayMonths < profile.constraints.minEmergencyRunwayMonths) {
      warnings.push(
        `Post-allocation emergency runway (${postTradeRunwayMonths} mo) falls below minimum buffer (${profile.constraints.minEmergencyRunwayMonths} mo).`
      );
    }

    const suitable = warnings.length === 0;
    const recommendedAction: SuitabilityResult["recommendedAction"] = matchedExclusion
      ? "Avoid"
      : !suitable
        ? "No Action"
        : "Consider";

    return {
      investorName: profile.displayName,
      symbol,
      assetClass,
      proposedAmountUsd: input.proposedAmountUsd,
      currentHoldingValueUsd: currentValue,
      projectedWeightPct,
      postTradeLiquidCashUsd,
      postTradeRunwayMonths,
      suitable,
      warnings,
      recommendedAction,
    };
  }

  evaluateMarketImpact(
    profile: InvestorProfile,
    input: { symbol: string; movePct: number }
  ): MarketImpactResult {
    const clean = input.symbol.trim().toUpperCase();
    const isGoldQuery = GOLD_EQUIVALENTS.has(clean);
    const matches = profile.portfolio.holdings.filter((h) => {
      const s = h.symbol.toUpperCase();
      return s === clean || (isGoldQuery && GOLD_EQUIVALENTS.has(s));
    });

    const cashFlow = this.computeCashFlow(profile);
    const totalValue = Math.max(1, profile.portfolio.totalValue);

    const matchingHoldings = matches.map((h) => {
      const impact = Number(((h.marketValue * input.movePct) / 100).toFixed(2));
      return {
        symbol: h.symbol,
        name: h.name,
        assetClass: h.assetClass,
        currentValueUsd: h.marketValue,
        weightPct: h.weightPct,
        estimatedDollarImpactUsd: impact,
        postMoveValueUsd: Number((h.marketValue + impact).toFixed(2)),
      };
    });

    const totalDollarImpactUsd = Number(
      matchingHoldings.reduce((s, h) => s + h.estimatedDollarImpactUsd, 0).toFixed(2)
    );
    const totalPortfolioImpactPct = Number(
      ((totalDollarImpactUsd / totalValue) * 100).toFixed(2)
    );

    const minCashNeeded =
      cashFlow.essentialMonthlyOutflows * profile.constraints.minEmergencyRunwayMonths;
    const cashHeadroom = Math.max(0, profile.portfolio.liquidCash - minCashNeeded);

    const isCrypto = CRYPTO_SYMBOLS.has(clean);
    const isCommodity = COMMODITY_SYMBOLS.has(clean);
    const currentExposedUsd = matchingHoldings.reduce(
      (s, h) => s + h.postMoveValueUsd,
      0
    );
    const postImpactTotalPortfolioUsd = Math.max(1, totalValue + totalDollarImpactUsd);
    const postImpactWeightPct = Number(
      ((currentExposedUsd / postImpactTotalPortfolioUsd) * 100).toFixed(2)
    );
    const capPct = isCrypto
      ? profile.constraints.maxCryptoPct
      : isCommodity
        ? profile.constraints.maxCommoditiesPct
        : profile.constraints.maxSingleStockPct;
    const capHeadroom = Math.max(0, (capPct / 100) * totalValue - currentExposedUsd);

    const excluded = profile.constraints.exclusions.some((ex) => {
      const lower = ex.toLowerCase();
      return (isCrypto && lower.includes("crypto")) || clean.toLowerCase().includes(lower);
    });

    const dipBuyHeadroomUsd = excluded
      ? 0
      : Number(Math.min(cashHeadroom, capHeadroom).toFixed(0));

    const constraintSummary: string[] = [];
    if (excluded) {
      constraintSummary.push(`Hard exclusion applies to ${clean}; no allocation permitted.`);
    } else {
      constraintSummary.push(
        `Category cap (${capPct}%) allows up to $${capHeadroom.toLocaleString("en-US", { maximumFractionDigits: 0 })} before breaching limit.`
      );
      constraintSummary.push(
        `Cash above ${profile.constraints.minEmergencyRunwayMonths}-mo emergency floor: $${cashHeadroom.toLocaleString("en-US", { maximumFractionDigits: 0 })}.`
      );
    }

    return {
      investorName: profile.displayName,
      symbol: clean,
      movePct: input.movePct,
      matchingHoldings,
      totalDollarImpactUsd,
      totalPortfolioImpactPct,
      postImpactWeightPct,
      dipBuyHeadroomUsd,
      emergencyRunwayMonths: cashFlow.emergencyRunwayMonths,
      monthlyInvestableSurplusUsd: cashFlow.monthlyInvestableSurplus,
      constraintSummary,
    };
  }

  private inferAssetClass(symbol: string): string {
    if (CRYPTO_SYMBOLS.has(symbol)) return "Digital Assets";
    if (COMMODITY_SYMBOLS.has(symbol)) return "Commodities";
    return "Single Stock";
  }
}
