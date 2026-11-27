import type { TaxAndCostImpact } from "../domain/decision";
import type { InvestorProfile } from "../domain/investor";

export interface JurisdictionTaxRule {
  code: string;
  label: string;
  equityLtcgDays: number;
  otherAssetLtcgDays: number;
  defaultStcgPct: number;
  defaultLtcgPct: number;
  cryptoFlatTaxPct?: number;
  capitalGainsExempt?: boolean;
  washSaleWindowDays: number; // 0 = no wash-sale rule in this jurisdiction
  washSaleRuleName: string;
}

export const JURISDICTION_TAX_RULES: Record<string, JurisdictionTaxRule> = {
  US: {
    code: "US",
    label: "US Federal IRS Rules (365d LTCG, 30-day Wash-Sale)",
    equityLtcgDays: 365,
    otherAssetLtcgDays: 365,
    defaultStcgPct: 32,
    defaultLtcgPct: 15,
    washSaleWindowDays: 30,
    washSaleRuleName: "IRS 30-day wash-sale rule",
  },
  IN: {
    code: "IN",
    label: "India Income Tax Rules (12m Listed Equity / 24m Non-Equity, 30% VDA Crypto, No Wash-Sale)",
    equityLtcgDays: 365,
    otherAssetLtcgDays: 730,
    defaultStcgPct: 20,
    defaultLtcgPct: 12.5,
    cryptoFlatTaxPct: 30,
    washSaleWindowDays: 0,
    washSaleRuleName: "No statutory wash-sale rule in India",
  },
  UK: {
    code: "UK",
    label: "UK HMRC CGT Rules (Flat Higher-Rate CGT, 30-day Bed-and-Breakfasting Rule)",
    equityLtcgDays: 0,
    otherAssetLtcgDays: 0,
    defaultStcgPct: 24,
    defaultLtcgPct: 24,
    washSaleWindowDays: 30,
    washSaleRuleName: "HMRC 30-day bed-and-breakfasting rule",
  },
  SG: {
    code: "SG",
    label: "Singapore IRAS Rules (0% Capital Gains Tax, No Wash-Sale)",
    equityLtcgDays: 0,
    otherAssetLtcgDays: 0,
    defaultStcgPct: 0,
    defaultLtcgPct: 0,
    capitalGainsExempt: true,
    washSaleWindowDays: 0,
    washSaleRuleName: "No capital gains tax or wash-sale rule in Singapore",
  },
  DEFAULT: {
    code: "GLOBAL",
    label: "Generic Jurisdiction Rules (Profile Tax Rates; Verify Local Wash-Sale Laws)",
    equityLtcgDays: 365,
    otherAssetLtcgDays: 365,
    defaultStcgPct: 25,
    defaultLtcgPct: 15,
    washSaleWindowDays: 0,
    washSaleRuleName: "Jurisdiction-specific wash-sale rules not configured",
  },
};

export function resolveJurisdictionTaxRule(rawJurisdiction?: string): JurisdictionTaxRule {
  const clean = (rawJurisdiction ?? "").trim().toUpperCase();
  if (clean === "US" || clean === "USA" || clean === "UNITED STATES") {
    return JURISDICTION_TAX_RULES.US;
  }
  if (clean === "IN" || clean === "IND" || clean === "INDIA") {
    return JURISDICTION_TAX_RULES.IN;
  }
  if (clean === "UK" || clean === "GB" || clean === "UNITED KINGDOM") {
    return JURISDICTION_TAX_RULES.UK;
  }
  if (clean === "SG" || clean === "SGP" || clean === "SINGAPORE") {
    return JURISDICTION_TAX_RULES.SG;
  }
  return JURISDICTION_TAX_RULES.DEFAULT;
}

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
 * Layer 9 Pure Domain Engine (zero I/O, Jurisdiction-Aware):
 * Computes deterministic capital gains tax drag using investor jurisdiction rules (US, IN, UK, SG, Global),
 * applies wash-sale / bed-and-breakfasting rules ONLY in jurisdictions where they legally apply,
 * and models liquidity-tier slippage + ETF expense-ratio drag.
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
    const asOfMs =
      Date.parse(params.asOfDate ?? params.profile.asOf ?? new Date().toISOString()) ||
      Date.now();

    const holding = params.profile.portfolio.holdings.find(
      (h) => h.symbol.toUpperCase() === sym
    );
    const assetClass = params.assetClass ?? holding?.assetClass ?? "US Equity";
    const lowerClass = assetClass.toLowerCase();
    const isCrypto =
      lowerClass.includes("crypto") ||
      lowerClass.includes("digital") ||
      ["BTC", "ETH", "SOL"].includes(sym);
    const isEquity =
      lowerClass.includes("equity") || lowerClass.includes("single") || lowerClass.includes("stock");

    const jurisdictionCode =
      params.profile.taxProfile?.filingJurisdiction || params.profile.jurisdiction || "US";
    const rule = resolveJurisdictionTaxRule(jurisdictionCode);

    const stcgRate =
      params.profile.taxProfile?.shortTermCapGainsPct ?? rule.defaultStcgPct;
    const ltcgRate =
      params.profile.taxProfile?.longTermCapGainsPct ?? rule.defaultLtcgPct;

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

      if (rule.capitalGainsExempt) {
        holdingPeriodStatus = "exempt";
        applicableTaxRatePct = 0;
      } else if (isCrypto && rule.cryptoFlatTaxPct !== undefined) {
        holdingPeriodStatus = "short_term";
        applicableTaxRatePct = rule.cryptoFlatTaxPct;
      } else {
        const ltcgCutoffDays = isEquity ? rule.equityLtcgDays : rule.otherAssetLtcgDays;
        if (ltcgCutoffDays === 0) {
          holdingPeriodStatus = "long_term";
          applicableTaxRatePct = ltcgRate;
        } else if (holding.acquiredAt) {
          const acqMs = Date.parse(holding.acquiredAt);
          const daysHeld = Number.isFinite(acqMs)
            ? Math.floor((asOfMs - acqMs) / (24 * 3600 * 1000))
            : 0;
          if (daysHeld >= ltcgCutoffDays) {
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
      }

      if (realizedGainUsd > 0 && applicableTaxRatePct > 0) {
        estimatedTaxDragUsd = Number(
          ((realizedGainUsd * applicableTaxRatePct) / 100).toFixed(2)
        );
      }
    }

    // Jurisdiction-gated wash-sale / bed-and-breakfasting check
    const washSaleRuleApplicable = rule.washSaleWindowDays > 0;
    let washSaleWarning: string | null = null;
    if (washSaleRuleApplicable && (action === "buy" || action === "rebalance")) {
      const recentLosses = params.profile.taxProfile?.recentLossSales ?? [];
      const matchingLoss = recentLosses.find((sale) => {
        if (sale.symbol.toUpperCase() !== sym) return false;
        const saleMs = Date.parse(sale.soldAt);
        if (!Number.isFinite(saleMs)) return false;
        const diffDays = Math.abs(asOfMs - saleMs) / (24 * 3600 * 1000);
        return diffDays <= rule.washSaleWindowDays;
      });
      if (matchingLoss) {
        washSaleWarning = `${rule.washSaleWindowDays}-day wash-sale collision (${rule.washSaleRuleName}): ${sym} was sold at a $${matchingLoss.lossUsd.toLocaleString("en-US")} loss on ${matchingLoss.soldAt}. Re-entering within ${rule.washSaleWindowDays} days defers or disallows the tax loss.`;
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

    const parts: string[] = [`[${rule.code}]`];
    if (action === "sell" || action === "rebalance") {
      if (rule.capitalGainsExempt) {
        parts.push("0% capital gains tax (exempt jurisdiction)");
      } else if (realizedGainUsd > 0) {
        parts.push(
          `Est. ${holdingPeriodStatus === "long_term" ? "LTCG" : "STCG"} tax drag: $${estimatedTaxDragUsd.toLocaleString("en-US")} (${applicableTaxRatePct}% on $${realizedGainUsd.toLocaleString("en-US")} gain)`
        );
      } else if (realizedGainUsd < 0) {
        parts.push(
          `Realizes $${Math.abs(realizedGainUsd).toLocaleString("en-US")} capital loss${washSaleRuleApplicable ? ` (triggers ${rule.washSaleWindowDays}-day ${rule.washSaleRuleName})` : ""}`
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
      parts.push("WASH-SALE ALERT");
    }

    return {
      action,
      symbol: sym,
      jurisdiction: rule.code,
      jurisdictionRuleApplied: rule.label,
      washSaleRuleApplicable,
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
