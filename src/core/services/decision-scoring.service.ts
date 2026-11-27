import type {
  DecisionGate,
  DecisionScoreCard,
  PositionSizingPlan,
} from "../domain/decision";
import type { InvestorProfile } from "../domain/investor";
import { DataQualityGuardService } from "./data-quality-guard.service";
import { LookThroughExposureService } from "./lookthrough-exposure.service";
import { OpportunityCostService } from "./opportunity-cost.service";
import { SuitabilityService } from "./suitability.service";
import { TaxCostService } from "./tax-cost.service";

/**
 * Starting institutional factor weights (illustrative defaults; dynamically re-normalized
 * over whatever asset-specific factor dimensions are supplied).
 */
export const BASELINE_SCORING_WEIGHTS: Record<string, number> = {
  fundamentals: 0.2,
  valuation: 0.15,
  quality: 0.15,
  momentum: 0.1,
  event: 0.1,
  portfolio_fit: 0.15,
  risk_adjusted: 0.15,
  // Common aliases supported seamlessly
  quantitative: 0.15,
  macro: 0.15,
};

function defaultDownsideLossPct(assetClass: string, symbol: string): number {
  const cls = assetClass.toLowerCase();
  const sym = symbol.toUpperCase();
  if (cls.includes("crypto") || cls.includes("digital") || ["BTC", "ETH", "SOL"].includes(sym)) {
    return 40;
  }
  if (cls.includes("single")) return 30;
  if (cls.includes("commod") || ["GLD", "IAU", "SLV"].includes(sym)) return 18;
  if (cls.includes("fixed") || cls.includes("bond") || cls.includes("inflation") || ["SGOV", "SCHP", "VTEB"].includes(sym)) {
    return 6;
  }
  return 20;
}

function defaultMaxPositionLossPct(riskProfile: string): number {
  const lower = riskProfile.toLowerCase();
  if (lower.includes("conserv") || lower.includes("preserv")) return 1.5;
  if (lower.includes("growth") || lower.includes("aggress") || lower.includes("tactical")) {
    return 3.5;
  }
  return 2.5;
}

/**
 * 5-Gate Sequential Recommendation Engine + Constrained Risk-Budget Position Sizing:
 * - Gate 1: Data Quality (fresh, verified inputs)
 * - Gate 2: Investment Quality (fundamentals, valuation, evidence)
 * - Gate 3: Investor Suitability (hard exclusions, liquidity runway, risk capacity)
 * - Gate 4: Portfolio Impact (direct + ETF look-through concentration cap)
 * - Gate 5: Opportunity & Timing (valuation discipline & staged-entry trigger)
 *
 * A high research score can NEVER override a failed safety, data-quality, or suitability gate.
 */
export class DecisionScoringService {
  constructor(
    private readonly suitability = new SuitabilityService(),
    private readonly lookThrough = new LookThroughExposureService(),
    private readonly taxCost = new TaxCostService(),
    private readonly opportunityCost = new OpportunityCostService(),
    private readonly qualityGuard = new DataQualityGuardService()
  ) { }

  evaluate(params: {
    profile: InvestorProfile;
    symbol: string;
    proposedAmountUsd: number;
    factorScores: Record<string, number>; // each 0..100
    customWeights?: Record<string, number>;
    assetClass?: string;
    estimatedDownsideLossPct?: number;
    maxPortfolioLossPct?: number;
    dataQualityWarnings?: string[];
    action?: "buy" | "sell" | "rebalance";
    expenseRatioBps?: number;
  }): DecisionScoreCard {
    const cleanScores: Record<string, number> = {};
    for (const [key, val] of Object.entries(params.factorScores)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        cleanScores[key] = Math.max(0, Math.min(100, val));
      }
    }

    const activeKeys = Object.keys(cleanScores);
    const rawWeights: Record<string, number> = {};
    let totalWeight = 0;
    for (const key of activeKeys) {
      const w =
        params.customWeights?.[key] !== undefined
          ? Math.max(0, params.customWeights[key])
          : BASELINE_SCORING_WEIGHTS[key] ?? 1 / Math.max(1, activeKeys.length);
      rawWeights[key] = w;
      totalWeight += w;
    }

    const effectiveWeights: Record<string, number> = {};
    let weightedScore = 0;
    for (const key of activeKeys) {
      const norm =
        totalWeight > 0
          ? rawWeights[key] / totalWeight
          : 1 / Math.max(1, activeKeys.length);
      effectiveWeights[key] = Number(norm.toFixed(4));
      weightedScore += cleanScores[key] * norm;
    }

    const compositeResearchScore = Number(weightedScore.toFixed(1));
    const researchSignal: DecisionScoreCard["researchSignal"] =
      compositeResearchScore >= 75
        ? "Strong"
        : compositeResearchScore >= 60
          ? "Constructive"
          : compositeResearchScore >= 45
            ? "Neutral"
            : "Weak";

    const cashFlow = this.suitability.computeCashFlow(params.profile);
    const suitability = this.suitability.evaluateAllocation(params.profile, {
      symbol: params.symbol,
      assetClass: params.assetClass,
      proposedAmountUsd: params.proposedAmountUsd,
    });
    const ltReport = this.lookThrough.analyze(params.profile, cashFlow);

    const totalValue = Math.max(1, params.profile.portfolio.totalValue);
    const upperSym = suitability.symbol.toUpperCase();
    const lowerClass = suitability.assetClass.toLowerCase();
    const isCrypto = lowerClass.includes("crypto") || lowerClass.includes("digital");
    const isCommodity =
      lowerClass.includes("commod") ||
      lowerClass.includes("gold") ||
      lowerClass.includes("precious");
    const isSingleStock = !isCrypto && !isCommodity && lowerClass.includes("single");

    const ltIssuer = ltReport.issuerExposures.find(
      (i) => i.symbol.toUpperCase() === upperSym
    );
    // For category-capped sleeves (commodities like IAU+GLD, or crypto like BTC+ETH),
    // aggregate the entire sleeve so splitting gold across IAU and GLD cannot bypass the cap.
    const currentCategorySleeveUsd = isCommodity
      ? params.profile.portfolio.holdings
          .filter((h) => /commod|gold|precious/i.test(h.assetClass))
          .reduce((sum, h) => sum + h.marketValue, 0)
      : isCrypto
        ? params.profile.portfolio.holdings
            .filter((h) => /crypto|digital/i.test(h.assetClass))
            .reduce((sum, h) => sum + h.marketValue, 0)
        : 0;
    const currentLookThroughUsd = Math.max(
      ltIssuer ? ltIssuer.totalUsd : suitability.currentHoldingValueUsd,
      currentCategorySleeveUsd
    );
    const projectedLookThroughWeightPct = Number(
      (((currentLookThroughUsd + params.proposedAmountUsd) / totalValue) * 100).toFixed(2)
    );

    const applicableCapPct = isCrypto
      ? params.profile.constraints.maxCryptoPct
      : isCommodity
        ? params.profile.constraints.maxCommoditiesPct
        : isSingleStock
          ? params.profile.constraints.maxSingleStockPct
          : 100;

    // ── 5 SEQUENTIAL DECISION GATES ──
    const profileStaleWarnings = this.qualityGuard
      .checkProfileFreshness(params.profile)
      .filter((w) => w.startsWith("PROFILE_STALE"));
    const warnings = [...(params.dataQualityWarnings ?? []), ...profileStaleWarnings];
    const hasCriticalDataErr = warnings.some((w) =>
      /^(STALE_FILING|SANITY_|EXTREME_TICK)/i.test(w)
    );
    const gate1: DecisionGate =
      activeKeys.length === 0 || hasCriticalDataErr
        ? {
          gateNumber: 1,
          gateId: "data_quality",
          label: "Data Quality",
          status: "fail",
          reason:
            activeKeys.length === 0
              ? "No verified factor inputs supplied."
              : `Critical data quality warning: ${warnings[0]}`,
        }
        : warnings.length > 0
          ? {
            gateNumber: 1,
            gateId: "data_quality",
            label: "Data Quality",
            status: "caution",
            reason: warnings[0],
          }
          : {
            gateNumber: 1,
            gateId: "data_quality",
            label: "Data Quality",
            status: "pass",
            reason: `${activeKeys.length} verified research dimensions scored with zero sanity errors.`,
          };

    const gate2: DecisionGate =
      compositeResearchScore < 45
        ? {
          gateNumber: 2,
          gateId: "investment_quality",
          label: "Investment Quality",
          status: "fail",
          reason: `Composite research quality (${compositeResearchScore}/100) is weak.`,
        }
        : compositeResearchScore < 60
          ? {
            gateNumber: 2,
            gateId: "investment_quality",
            label: "Investment Quality",
            status: "caution",
            reason: `Composite research quality (${compositeResearchScore}/100) is neutral — monitor before committing.`,
          }
          : {
            gateNumber: 2,
            gateId: "investment_quality",
            label: "Investment Quality",
            status: "pass",
            reason: `${researchSignal} investment thesis (${compositeResearchScore}/100).`,
          };

    const hardExclusion = suitability.recommendedAction === "Avoid";
    const runwayBreached =
      suitability.postTradeRunwayMonths <
      params.profile.constraints.minEmergencyRunwayMonths;
    const gate3: DecisionGate = hardExclusion
      ? {
        gateNumber: 3,
        gateId: "investor_suitability",
        label: "Investor Suitability",
        status: "fail",
        reason:
          suitability.warnings.find((w) => /exclusion/i.test(w)) ??
          "Violates investor hard exclusion.",
      }
      : runwayBreached
        ? {
          gateNumber: 3,
          gateId: "investor_suitability",
          label: "Investor Suitability",
          status: "fail",
          reason: `Post-trade runway (${suitability.postTradeRunwayMonths} mo) breaches ${params.profile.constraints.minEmergencyRunwayMonths} mo emergency floor.`,
        }
        : ltReport.riskCapacity.financialRiskCapacity === "Constrained"
          ? {
            gateNumber: 3,
            gateId: "investor_suitability",
            label: "Investor Suitability",
            status: "caution",
            reason: "Financial risk capacity is currently constrained despite acceptable runway.",
          }
          : {
            gateNumber: 3,
            gateId: "investor_suitability",
            label: "Investor Suitability",
            status: "pass",
            reason: `Fits mandate & ${ltReport.riskCapacity.financialRiskCapacity} financial risk capacity (${suitability.postTradeRunwayMonths} mo post-trade runway).`,
          };

    const lookThroughBreached =
      projectedLookThroughWeightPct > applicableCapPct;
    const directCapBreached = suitability.warnings.some((w) => /cap/i.test(w));
    const gate4: DecisionGate =
      directCapBreached || lookThroughBreached
        ? {
          gateNumber: 4,
          gateId: "portfolio_impact",
          label: "Portfolio Impact",
          status: "fail",
          reason:
            ltIssuer && ltIssuer.indirectViaEtfsUsd > 0
              ? `Projected ETF look-through weight (${projectedLookThroughWeightPct}%) exceeds ${applicableCapPct}% cap (includes indirect ETF exposure).`
              : `Projected weight (${suitability.projectedWeightPct}%) exceeds ${applicableCapPct}% category cap.`,
        }
        : projectedLookThroughWeightPct >= applicableCapPct * 0.85 &&
          applicableCapPct < 100
          ? {
            gateNumber: 4,
            gateId: "portfolio_impact",
            label: "Portfolio Impact",
            status: "caution",
            reason: `Projected look-through weight (${projectedLookThroughWeightPct}%) approaches ${applicableCapPct}% cap.`,
          }
          : {
            gateNumber: 4,
            gateId: "portfolio_impact",
            label: "Portfolio Impact",
            status: "pass",
            reason: `Projected look-through weight (${projectedLookThroughWeightPct}%) remains within ${applicableCapPct}% cap.`,
          };

    const valScore = cleanScores.valuation;
    const momScore = cleanScores.momentum;
    const estLossPct = Math.max(
      2,
      Math.min(
        90,
        params.estimatedDownsideLossPct ??
        defaultDownsideLossPct(suitability.assetClass, upperSym)
      )
    );
    const taxAndCostImpact = this.taxCost.evaluateTradeCosts({
      profile: params.profile,
      symbol: upperSym,
      action: params.action ?? "buy",
      amountUsd: params.proposedAmountUsd,
      assetClass: suitability.assetClass,
      expenseRatioBps: params.expenseRatioBps,
    });

    const expensiveValuation = valScore !== undefined && valScore < 45;
    const volatileOrWeakTiming =
      (momScore !== undefined && momScore < 50) || estLossPct >= 25;
    const hasTaxFrictionCaution =
      Boolean(taxAndCostImpact.washSaleWarning) ||
      (taxAndCostImpact.holdingPeriodStatus === "short_term" &&
        taxAndCostImpact.immediateFrictionPct >= 4);

    const gate5: DecisionGate = expensiveValuation
      ? {
        gateNumber: 5,
        gateId: "opportunity_timing",
        label: "Opportunity & Timing",
        status: "caution",
        reason: `Valuation score (${valScore}/100) indicates limited margin of safety — wait for better entry or stage gradually.`,
      }
      : hasTaxFrictionCaution
        ? {
          gateNumber: 5,
          gateId: "opportunity_timing",
          label: "Opportunity & Timing",
          status: "caution",
          reason:
            taxAndCostImpact.washSaleWarning ??
            `High short-term tax/execution friction (${taxAndCostImpact.immediateFrictionPct}% of trade) — consider waiting for LTCG eligibility or staging.`,
        }
        : volatileOrWeakTiming
          ? {
            gateNumber: 5,
            gateId: "opportunity_timing",
            label: "Opportunity & Timing",
            status: "caution",
            reason: `Elevated downside volatility (${estLossPct}% est. drawdown) — stage entry across tranches instead of lump sum.`,
          }
          : {
            gateNumber: 5,
            gateId: "opportunity_timing",
            label: "Opportunity & Timing",
            status: "pass",
            reason: `Acceptable entry profile (${estLossPct}% modeled downside).`,
          };

    const gates: DecisionGate[] = [gate1, gate2, gate3, gate4, gate5];

    // ── CONSTRAINED RISK-BUDGET POSITION SIZING ──
    const maxLossPct =
      params.maxPortfolioLossPct ??
      defaultMaxPositionLossPct(params.profile.riskProfile);
    const maxAcceptablePortfolioLossUsd = Number(
      ((totalValue * maxLossPct) / 100).toFixed(0)
    );
    const riskBudgetAmountUsd = Number(
      (maxAcceptablePortfolioLossUsd / (estLossPct / 100)).toFixed(0)
    );
    const minCashFloor =
      cashFlow.essentialMonthlyOutflows *
      params.profile.constraints.minEmergencyRunwayMonths;
    const cashRunwayHeadroomUsd = Number(
      Math.max(0, params.profile.portfolio.liquidCash - minCashFloor).toFixed(0)
    );

    const currentCategoryExposureUsd = isCrypto
      ? params.profile.portfolio.holdings
        .filter((h) => /crypto|digital/i.test(h.assetClass))
        .reduce((s, h) => s + h.marketValue, 0)
      : isCommodity
        ? params.profile.portfolio.holdings
          .filter((h) => /commod/i.test(h.assetClass))
          .reduce((s, h) => s + h.marketValue, 0)
        : currentLookThroughUsd;

    const concentrationCapHeadroomUsd = hardExclusion
      ? 0
      : Number(
        Math.max(
          0,
          (applicableCapPct / 100) * totalValue - currentCategoryExposureUsd
        ).toFixed(0)
      );

    const criticalGateFailed =
      gate1.status === "fail" ||
      gate2.status === "fail" ||
      gate3.status === "fail" ||
      gate4.status === "fail";

    const rawMaxSafe = Math.min(
      riskBudgetAmountUsd,
      cashRunwayHeadroomUsd,
      concentrationCapHeadroomUsd
    );
    const maxSafeAmountUsd =
      hardExclusion || gate1.status === "fail" || gate2.status === "fail"
        ? 0
        : Number(Math.max(0, rawMaxSafe).toFixed(0));

    let bindingConstraint = "Single-position risk budget";
    if (hardExclusion) {
      bindingConstraint = "Investor hard exclusion (0% permitted)";
    } else if (gate1.status === "fail") {
      bindingConstraint = "Failed data quality gate";
    } else if (gate2.status === "fail") {
      bindingConstraint = "Weak investment quality";
    } else if (
      concentrationCapHeadroomUsd <= cashRunwayHeadroomUsd &&
      concentrationCapHeadroomUsd <= riskBudgetAmountUsd
    ) {
      bindingConstraint = `${applicableCapPct}% concentration / look-through cap`;
    } else if (
      cashRunwayHeadroomUsd <= riskBudgetAmountUsd &&
      cashRunwayHeadroomUsd <= concentrationCapHeadroomUsd
    ) {
      bindingConstraint = `${params.profile.constraints.minEmergencyRunwayMonths}-month emergency cash runway floor`;
    }

    const effectiveAllocUsd = Math.min(params.proposedAmountUsd, maxSafeAmountUsd);
    const entryStrategy: PositionSizingPlan["entryStrategy"] =
      criticalGateFailed || maxSafeAmountUsd <= 0 || expensiveValuation
        ? "do_not_enter"
        : gate5.status === "caution"
          ? "staged_tranches"
          : "lump_sum";
    const recommendedTranches =
      entryStrategy === "do_not_enter"
        ? 0
        : entryStrategy === "staged_tranches"
          ? 3
          : 1;
    const trancheSizeUsd =
      recommendedTranches > 0
        ? Number((effectiveAllocUsd / recommendedTranches).toFixed(0))
        : 0;

    const positionSizing: PositionSizingPlan = {
      proposedAmountUsd: params.proposedAmountUsd,
      maxSafeAmountUsd,
      riskBudgetAmountUsd,
      cashRunwayHeadroomUsd,
      concentrationCapHeadroomUsd,
      bindingConstraint,
      estimatedDownsideLossPct: estLossPct,
      maxAcceptablePortfolioLossUsd,
      entryStrategy,
      recommendedTranches,
      trancheSizeUsd,
      sizingNote:
        entryStrategy === "do_not_enter"
          ? `Do not commit capital (${bindingConstraint}; max safe headroom $${maxSafeAmountUsd.toLocaleString("en-US")}).`
          : entryStrategy === "staged_tranches"
            ? `Stage up to $${effectiveAllocUsd.toLocaleString("en-US")} across ${recommendedTranches} tranches (~$${trancheSizeUsd.toLocaleString("en-US")} each); bounded by ${bindingConstraint}.`
            : `Up to $${effectiveAllocUsd.toLocaleString("en-US")} fits within risk budget ($${riskBudgetAmountUsd.toLocaleString("en-US")}), runway, and cap; bounded by ${bindingConstraint}.`,
    };

    // ── FINAL GATE-CONSTRAINED DECISION ──
    const allFlags = [...suitability.warnings];
    if (lookThroughBreached && !directCapBreached) {
      allFlags.push(gate4.reason);
    }
    if (taxAndCostImpact.washSaleWarning) {
      allFlags.push(taxAndCostImpact.washSaleWarning);
    }

    let finalDecision: DecisionScoreCard["finalDecision"] = "No Action";
    let overrideReason: string | null = null;

    if (hardExclusion) {
      finalDecision = "Avoid";
      overrideReason = `Research signal (${compositeResearchScore}/100) overridden by investor hard exclusion (Gate 3).`;
    } else if (gate1.status === "fail") {
      finalDecision = "No Action";
      overrideReason = `Blocked at Gate 1 (Data Quality): ${gate1.reason}`;
    } else if (gate3.status === "fail" || gate4.status === "fail") {
      finalDecision = "No Action";
      overrideReason = `Research signal (${compositeResearchScore}/100) blocked by portfolio concentration, look-through overlap, or emergency runway constraint.`;
    } else if (gate2.status === "fail") {
      finalDecision = "Avoid";
    } else if (expensiveValuation) {
      finalDecision = "Hold / Monitor";
      overrideReason = `Strong asset but Gate 5 (Valuation ${valScore}/100) flags expensive entry — monitor for pullback.`;
    } else if (compositeResearchScore >= 65) {
      finalDecision = "Consider";
    } else if (compositeResearchScore >= 45) {
      finalDecision = "Hold / Monitor";
    } else {
      finalDecision = "Avoid";
    }

    const oppCost = this.opportunityCost.compare({
      profile: params.profile,
      cashFlow,
      lookThrough: ltReport,
      symbol: upperSym,
      proposedAmountUsd: params.proposedAmountUsd,
      compositeResearchScore,
      estimatedDownsideLossPct: estLossPct,
    });

    return {
      investorName: params.profile.displayName,
      symbol: upperSym,
      proposedAmountUsd: params.proposedAmountUsd,
      factorScores: cleanScores,
      effectiveWeights,
      compositeResearchScore,
      researchSignal,
      gates,
      positionSizing,
      taxAndCostImpact,
      opportunityCostAlternatives: oppCost.alternatives,
      preferredAlternativeSummary: oppCost.preferredAlternativeSummary,
      finalDecision,
      overrideReason,
      suitabilityFlags: allFlags,
      postTradeLiquidCashUsd: Math.max(
        0,
        Number((params.profile.portfolio.liquidCash - params.proposedAmountUsd).toFixed(2))
      ),
      postTradeRunwayMonths: suitability.postTradeRunwayMonths,
      projectedWeightPct: suitability.projectedWeightPct,
      projectedLookThroughWeightPct,
      calibrationNote:
        "5 sequential gates execute before ranking; Layer 9 applies jurisdiction-specific tax/wash-sale rules, opportunity-cost benchmarks the trade against cash/debt/index alternatives, and risk-budget sizing caps exposure by max loss, runway, and ETF look-through limits.",
    };
  }
}
