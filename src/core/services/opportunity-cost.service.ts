import type { OpportunityCostAlternative } from "../domain/decision";
import type { CashFlowCapacity, InvestorProfile } from "../domain/investor";
import type { LookThroughReport } from "./lookthrough-exposure.service";

const DEFAULT_RISK_FREE_TBILL_YIELD_PCT = 4.4;
const BROAD_INDEX_BASELINE_RETURN_PCT = 8.5;

/**
 * Pure Domain Opportunity-Cost Comparator (Zero I/O):
 * Answers the core wealth-management question:
 * "Why allocate capital to asset X instead of holding T-bills/cash, paying down existing
 *  high-APR debt, adding to a diversified broad index ETF, or reducing an overweight breach?"
 */
export class OpportunityCostService {
  compare(params: {
    profile: InvestorProfile;
    cashFlow: CashFlowCapacity;
    lookThrough: LookThroughReport;
    symbol: string;
    proposedAmountUsd: number;
    compositeResearchScore: number;
    estimatedDownsideLossPct: number;
    riskFreeYieldPct?: number;
  }): {
    alternatives: OpportunityCostAlternative[];
    preferredAlternativeSummary: string | null;
  } {
    const {
      profile,
      lookThrough,
      symbol,
      proposedAmountUsd,
      compositeResearchScore,
      estimatedDownsideLossPct,
    } = params;
    const rfYield = params.riskFreeYieldPct ?? DEFAULT_RISK_FREE_TBILL_YIELD_PCT;
    const sym = symbol.toUpperCase();
    const alternatives: OpportunityCostAlternative[] = [];

    // Implied risk-adjusted expected edge heuristic from research score vs downside volatility
    const impliedExpectedReturnPct = Number(
      (((compositeResearchScore - 40) / 60) * 14).toFixed(1)
    );

    // 1. Risk-Free Cash / Short Treasuries (SGOV)
    const cashBeats =
      compositeResearchScore < 65 ||
      (impliedExpectedReturnPct - rfYield < 2.5 && estimatedDownsideLossPct >= 15);
    alternatives.push({
      id: "alt_risk_free_tbill",
      label: `Hold Short-Term Treasuries / Cash (~${rfYield.toFixed(1)}% yield)`,
      category: "risk_free_cash",
      expectedAnnualBenefitPct: rfYield,
      downsideRiskPct: 0.5,
      rationale: cashBeats
        ? `Risk-free ${rfYield.toFixed(1)}% yield with near-zero drawdown beats a ${compositeResearchScore}/100 thesis carrying ~${estimatedDownsideLossPct}% downside risk.`
        : `Hurdle benchmark: ${sym} must clear ~${rfYield.toFixed(1)}% risk-free yield plus an equity/volatility risk premium to justify committing $${proposedAmountUsd.toLocaleString("en-US")}.`,
      beatsProposedTrade: cashBeats,
    });

    // 2. Paying Down Highest-APR Liability (Guaranteed After-Tax Equivalent Return!)
    const sortedDebts = [...profile.liabilities]
      .filter((l) => l.balance > 0 && l.aprPct > 0)
      .sort((a, b) => b.aprPct - a.aprPct);
    const highestDebt = sortedDebts[0];
    if (highestDebt) {
      // Paying down >= 7% APR debt beats almost all volatile investments risk-adjusted
      const debtBeats =
        highestDebt.aprPct >= 7.0 ||
        (highestDebt.aprPct >= rfYield + 1.5 && compositeResearchScore < 75);
      alternatives.push({
        id: "alt_debt_paydown",
        label: `Pay Down ${highestDebt.name} (${highestDebt.aprPct}% APR, $${highestDebt.balance.toLocaleString("en-US")} balance)`,
        category: "debt_paydown",
        expectedAnnualBenefitPct: highestDebt.aprPct,
        downsideRiskPct: 0,
        rationale: debtBeats
          ? `Guaranteed ${highestDebt.aprPct}% risk-free return from retiring debt outweighs taking ~${estimatedDownsideLossPct}% drawdown risk in ${sym}.`
          : `Low-APR liability (${highestDebt.aprPct}%) is below long-term expected portfolio returns, so investing excess surplus can be justified if all 5 gates pass.`,
        beatsProposedTrade: debtBeats,
      });
    }

    // 3. Diversified Broad Index ETF (VOO / VTI) — relevant whenever evaluating a concentrated single stock or crypto
    if (!["VOO", "VTI", "SPY", "IVV", "SGOV", "CASH"].includes(sym)) {
      const indexBeats =
        estimatedDownsideLossPct >= 25 && compositeResearchScore < 72;
      alternatives.push({
        id: "alt_broad_index",
        label: "Allocate to Broad Diversified Index ETF (VOO / VTI · 3 bps ER)",
        category: "broad_index",
        expectedAnnualBenefitPct: BROAD_INDEX_BASELINE_RETURN_PCT,
        downsideRiskPct: 18,
        rationale: indexBeats
          ? `Broad index exposure avoids idiosyncratic single-asset risk (~${estimatedDownsideLossPct}% modeled drawdown in ${sym}) for 3 bps/yr.`
          : `Benchmark alternative: ${sym} needs clear alpha or diversification value over a 3 bps diversified core index.`,
        beatsProposedTrade: indexBeats,
      });
    }

    // 4. Rebalance / Trim Active Overweight Breach Before Adding New Risk
    const activeBreach = lookThrough.issuerExposures.find(
      (i) => i.breachesSingleStockCap
    );
    if (activeBreach && activeBreach.symbol.toUpperCase() !== sym) {
      const materialBreach =
        activeBreach.totalWeightPct > profile.constraints.maxSingleStockPct + 1;
      alternatives.push({
        id: "alt_trim_breach",
        label: `First Trim Overweight ${activeBreach.symbol} (${activeBreach.totalWeightPct}% > ${profile.constraints.maxSingleStockPct}% cap)`,
        category: "rebalance_trim",
        expectedAnnualBenefitPct: rfYield,
        downsideRiskPct: 0,
        rationale: `Portfolio currently has an active hidden look-through breach in ${activeBreach.symbol} (${activeBreach.sources.join(" + ")}). Trimming concentrated risk should be prioritized ahead of deploying new capital.`,
        beatsProposedTrade: materialBreach,
      });
    }

    const winners = alternatives.filter((a) => a.beatsProposedTrade);
    const preferredAlternativeSummary =
      winners.length > 0
        ? `Opportunity-cost alert: ${winners[0].label} currently offers a superior risk-adjusted alternative (${winners[0].rationale})`
        : null;

    return { alternatives, preferredAlternativeSummary };
  }
}
