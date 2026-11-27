import type { TaxAndCostImpact } from "../domain/decision";
import type { InvestorProfile } from "../domain/investor";

const KNOWN_ETF_EXPENSE_RATIO_BPS: Record<string, number> = {
  SGOV: 9,
  SCHP: 3,
  SCHD: 6,
  VTEB: 5,
  GLD: 40,
  IAU: 25,
  QQQM: 15,
  QQQ: 20,
  SPY: 9,
  VOO: 3,
  VTI: 3,
  SMH: 35,
  SOXX: 35,
  TLT: 15,
};

function defaultSlippageBps(assetClass: string, symbol: string): number {
  const sym = symbol.toUpperCase();
  const cls = assetClass.toLowerCase();
  if (sym === "CASH") return 0;
  if (cls.includes("crypto") || cls.includes("digital") || ["BTC", "ETH", "SOL"].includes(sym)) {
    return 15;
  }
  if (cls.includes("fixed") || cls.includes("bond") || cls.includes("inflation")) {
    return 3;
  }
  if (cls.includes("commod") || ["GLD", "IAU", "SLV"].includes(sym)) {
    return 5;
  }
  if (cls.includes("single")) {
    return 6;
  }
  return 4;
}

/**
 * Layer 9 Pure Domain Engine (zero I/O):
 * Computes deterministic capital gains tax drag (STCG vs. LTCG from lot cost basis & acquisition date),
 * 30-day IRS wash-sale collision detection, liquidity-tier slippage friction, and ETF annual expense drag.
 */
export class TaxCostService {
  evaluateTradeCosts(params: {
    profile: InvestorProfile;
    symbol: string;
    action?: "buy" | "sell" | "rebalance";
    amountUsd: number;
    assetClass?: string;
    expenseRatioBps?: number;
    asOfDate?: string;
  }): TaxAndCostImpact {
    const sym = params.symbol.toUpperCase();
    const action = params.action ?? "buy";
    const amount = Math.max(0, params.amountUsd);
    const asOfMs = Date.parse(params.asOfDate ?? params.profile.asOf ?? new Date().toISOString()) || Date.now();

    const holding = params.profile.portfolio.holdings.find(
      (h) => h.symbol.toUpperCase() === sym
    );
    const assetClass = params.assetClass ?? holding?.assetClass ?? "US Equity";

    const stcgRate = params.profile.taxProfile?.shortTermCapGainsPct ?? 32;
    const ltcgRate = params.profile.taxProfile?.longTermCapGainsPct ?? 15;

    let holdingPeriodStatus: TaxAndCostImpact["holdingPeriodStatus"] = "n/a";
    let realizedGainUsd = 0;
    let applicableTaxRatePct = 0;
    let estimatedTaxDragUsd = 0;

    if ((action === "sell" || action === "rebalance") && holding && holding.marketValue > 0 && amount > 0) {
      const sellAmt = Math.min(amount, holding.marketValue);
      const frac = sellAmt / holding.marketValue;
      if (typeof holding.costBasisUsd === "number") {
        const proportionalBasis = holding.costBasisUsd * frac;
        realizedGainUsd = Number((sellAmt - proportionalBasis).toFixed(2));
      }

      if (holding.acquiredAt) {
        const acqMs = Date.parse(holding.acquiredAt);
        const daysHeld = Number.isFinite(acqMs)
          ? Math.floor((asOfMs - acqMs) / (24 * 3600 * 1000))
          : 0;
        if (daysHeld >= 365) {
          holdingPeriodStatus = "long_term";
          applicableTaxRatePct = ltcgRate;
        } else {
          holdingPeriodStatus = "short_term";
          applicableTaxRatePct = stcgRate;
        }
      } else {
        holdingPeriodStatus = "short_term";
        applicableTaxRatePct = stcgRate;
      }

      if (realizedGainUsd > 0) {
        estimatedTaxDragUsd = Number(
          ((realizedGainUsd * applicableTaxRatePct) / 100).toFixed(2)
        );
      }
    }

    // 30-Day Wash-Sale Check on buys / rebalances into a recently sold loss position
    let washSaleWarning: string | null = null;
    if (action === "buy" || action === "rebalance") {
      const recentLosses = params.profile.taxProfile?.recentLossSales ?? [];
      const matchingLoss = recentLosses.find((sale) => {
        if (sale.symbol.toUpperCase() !== sym) return false;
        const saleMs = Date.parse(sale.soldAt);
        if (!Number.isFinite(saleMs)) return false;
        const diffDays = Math.abs(asOfMs - saleMs) / (24 * 3600 * 1000);
        return diffDays <= 30;
      });
      if (matchingLoss) {
        washSaleWarning = `30-day wash-sale collision: ${sym} was sold at a $${matchingLoss.lossUsd.toLocaleString("en-US")} loss on ${matchingLoss.soldAt}. Re-entering within 30 days defers the tax loss.`;
      }
    }

    const estimatedSlippageBps = defaultSlippageBps(assetClass, sym);
    const estimatedSlippageUsd = Number(((amount * estimatedSlippageBps) / 10000).toFixed(2));

    const expenseRatioBps =
      params.expenseRatioBps ??
      holding?.expenseRatioBps ??
      KNOWN_ETF_EXPENSE_RATIO_BPS[sym] ??
      0;
    const annualFeeDragUsd = Number(((amount * expenseRatioBps) / 10000).toFixed(2));

    const totalImmediateFrictionUsd = Number(
      (estimatedTaxDragUsd + estimatedSlippageUsd).toFixed(2)
    );
    const immediateFrictionPct =
      amount > 0 ? Number(((totalImmediateFrictionUsd / amount) * 100).toFixed(2)) : 0;

    const parts: string[] = [];
    if (action === "sell" || action === "rebalance") {
      if (realizedGainUsd > 0) {
        parts.push(
          `Est. ${holdingPeriodStatus === "long_term" ? "LTCG" : "STCG"} tax drag: $${estimatedTaxDragUsd.toLocaleString("en-US")} (${applicableTaxRatePct}% on $${realizedGainUsd.toLocaleString("en-US")} gain)`
        );
      } else if (realizedGainUsd < 0) {
        parts.push(
          `Realizes $${Math.abs(realizedGainUsd).toLocaleString("en-US")} capital loss (potential tax-loss harvest; triggers 30-day wash-sale window)`
        );
      } else {
        parts.push("Zero estimated realized capital gain tax");
      }
    }
    parts.push(`Slippage ~${estimatedSlippageBps} bps ($${estimatedSlippageUsd.toLocaleString("en-US")})`);
    if (expenseRatioBps > 0) {
      parts.push(`ER ${expenseRatioBps} bps ($${annualFeeDragUsd.toLocaleString("en-US")}/yr)`);
    }
    if (washSaleWarning) {
      parts.push(`WASH-SALE ALERT`);
    }

    return {
      action,
      symbol: sym,
      holdingPeriodStatus,
      realizedGainUsd,
      applicableTaxRatePct,
      estimatedTaxDragUsd,
      estimatedSlippageBps,
      estimatedSlippageUsd,
      expenseRatioBps,
      annualFeeDragUsd,
      totalImmediateFrictionUsd,
      immediateFrictionPct,
      washSaleWarning,
      summary: parts.join(" · "),
    };
  }
}
