import { mean, quantile } from "simple-statistics";
import type { CashFlowCapacity, InvestorProfile } from "../domain/investor";

export interface HoldingRiskContribution {
  symbol: string;
  assetClass: string;
  weightPct: number;
  annualizedVolPct: number;
  marginalRiskContributionPct: number;
  riskContributionSharePct: number;
}

export interface StressScenarioInput {
  name: string;
  description: string;
  shocksByCategory: {
    equityPct?: number;
    singleStockPct?: number;
    commoditiesPct?: number;
    cryptoPct?: number;
    fixedIncomePct?: number;
    cashPct?: number;
  };
  incomeStopMonths?: number;
}

export interface StressScenarioResult {
  name: string;
  description: string;
  estimatedDollarImpactUsd: number;
  estimatedPortfolioImpactPct: number;
  postShockPortfolioUsd: number;
  postShockRunwayMonths: number;
  breachesRunwayFloor: boolean;
}

export interface PortfolioRiskReport {
  investorName: string;
  totalPortfolioUsd: number;
  alignedTradingDays: number;
  shrinkageIntensity: number;
  annualizedPortfolioVolPct: number;
  diversificationRatio: number;
  dailyVaR95Pct: number;
  dailyCVaR95Pct: number;
  dailyVaR95Usd: number;
  dailyCVaR95Usd: number;
  historicalMaxDrawdownPct: number;
  riskContributions: HoldingRiskContribution[];
  stressScenarios: StressScenarioResult[];
  /** Explicit model assumptions, sample-size bounds, and fat-tail / correlation-breakdown caveats. */
  modelAssumptionsAndLimitations: string[];
  methodologyNote: string;
}

export const DEFAULT_STRESS_SCENARIOS: StressScenarioInput[] = [
  {
    name: "Equity / AI Drawdown (-20%)",
    description: "Broad equity correction (-20%), crypto risk-off (-35%), gold defensive bid (+4%), short Treasuries (+1.5%).",
    shocksByCategory: {
      equityPct: -20,
      singleStockPct: -24,
      cryptoPct: -35,
      commoditiesPct: 4,
      fixedIncomePct: 1.5,
      cashPct: 0,
    },
  },
  {
    name: "Systemic Liquidity & Margin Wash",
    description: "Cross-asset deleveraging where liquid safe havens (gold -10%) sell off alongside equities (-15%) and crypto (-30%).",
    shocksByCategory: {
      equityPct: -15,
      singleStockPct: -18,
      cryptoPct: -30,
      commoditiesPct: -10,
      fixedIncomePct: 0.5,
      cashPct: 0,
    },
  },
  {
    name: "Real-Yield +100 bps Rate Shock",
    description: "Hawkish inflation/real-yield repricing hitting long duration (-7%), equities (-12%), gold (-8%), and crypto (-18%).",
    shocksByCategory: {
      equityPct: -12,
      singleStockPct: -14,
      cryptoPct: -18,
      commoditiesPct: -8,
      fixedIncomePct: -5,
      cashPct: 0.5,
    },
  },
  {
    name: "6-Month Income Stop + Mild Market Dip",
    description: "Primary earned income halts for 6 months alongside a -10% equity pullback; tests cash survival without forced asset sales.",
    shocksByCategory: {
      equityPct: -10,
      singleStockPct: -12,
      cryptoPct: -15,
      commoditiesPct: -2,
      fixedIncomePct: 0,
      cashPct: 0,
    },
    incomeStopMonths: 6,
  },
];

function classifyShockBucket(
  symbol: string,
  assetClass: string
): keyof StressScenarioInput["shocksByCategory"] {
  const sym = symbol.toUpperCase();
  const cls = assetClass.toLowerCase();
  if (cls.includes("cash") || sym === "CASH") return "cashPct";
  if (cls.includes("crypto") || cls.includes("digital") || ["BTC", "ETH", "SOL"].includes(sym)) {
    return "cryptoPct";
  }
  if (cls.includes("commod") || ["GLD", "IAU", "SLV"].includes(sym)) {
    return "commoditiesPct";
  }
  if (
    cls.includes("fixed") ||
    cls.includes("bond") ||
    cls.includes("inflation") ||
    ["SGOV", "SCHP", "VTEB", "TLT"].includes(sym)
  ) {
    return "fixedIncomePct";
  }
  if (cls.includes("single")) return "singleStockPct";
  return "equityPct";
}

/**
 * Pure Domain Service (Zero I/O):
 * Computes Ledoit-Wolf Constant-Correlation Shrinkage Covariance (Sigma_hat),
 * full-portfolio volatility sqrt(w^T Sigma_hat w), per-holding risk contribution %,
 * diversification ratio, historical 95% VaR/CVaR, and multi-scenario wealth stress tests.
 */
export class PortfolioRiskService {
  /**
   * Computes Ledoit-Wolf constant-correlation shrinkage covariance matrix over T x N daily returns (in %).
   * Returns both the shrunk covariance matrix (daily %^2 units) and effective shrinkage intensity delta.
   */
  computeShrinkageCovariance(
    seriesRows: number[][],
    explicitIntensity?: number
  ): {
    sampleCovariance: number[][];
    shrunkCovariance: number[][];
    shrinkageIntensity: number;
  } {
    const k = seriesRows.length;
    if (k === 0) {
      return { sampleCovariance: [], shrunkCovariance: [], shrinkageIntensity: 0 };
    }
    const t = Math.min(...seriesRows.map((r) => r.length));
    if (t < 3) {
      const zero = Array.from({ length: k }, () => new Array<number>(k).fill(0));
      return { sampleCovariance: zero, shrunkCovariance: zero, shrinkageIntensity: 0 };
    }

    const means = seriesRows.map((r) => mean(r.slice(0, t)));
    const S: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));

    for (let i = 0; i < k; i++) {
      for (let j = i; j < k; j++) {
        let sum = 0;
        for (let d = 0; d < t; d++) {
          sum += (seriesRows[i][d] - means[i]) * (seriesRows[j][d] - means[j]);
        }
        const cov = sum / (t - 1);
        S[i][j] = cov;
        S[j][i] = cov;
      }
    }

    const stds = S.map((row, i) => Math.sqrt(Math.max(0, row[i])));

    // Average pairwise sample correlation r_bar (excluding zero-variance cash assets)
    let corrSum = 0;
    let corrCount = 0;
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        if (stds[i] > 1e-12 && stds[j] > 1e-12) {
          corrSum += S[i][j] / (stds[i] * stds[j]);
          corrCount++;
        }
      }
    }
    const rBar = corrCount > 0 ? Math.max(-0.5, Math.min(0.95, corrSum / corrCount)) : 0;

    // Constant-correlation structured target F
    const F: number[][] = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) =>
        i === j ? S[i][i] : rBar * stds[i] * stds[j]
      )
    );

    // Data-driven shrinkage intensity inversely proportional to sample depth T/K
    const autoDelta = Math.max(0.08, Math.min(0.65, (k + 2) / Math.max(10, t + k)));
    const delta =
      explicitIntensity !== undefined
        ? Math.max(0, Math.min(1, explicitIntensity))
        : Number(autoDelta.toFixed(3));

    const shrunk: number[][] = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) => (1 - delta) * S[i][j] + delta * F[i][j])
    );

    return {
      sampleCovariance: S,
      shrunkCovariance: shrunk,
      shrinkageIntensity: delta,
    };
  }

  analyzePortfolioRisk(params: {
    profile: InvestorProfile;
    cashFlow: CashFlowCapacity;
    datedReturnsBySymbol: Record<string, Array<{ date: string; value: number }>>;
    customScenarios?: StressScenarioInput[];
  }): PortfolioRiskReport {
    const { profile, cashFlow, datedReturnsBySymbol } = params;
    const totalValue = Math.max(1, profile.portfolio.totalValue);
    const holdings = profile.portfolio.holdings;

    // Collect union of dates from available non-cash market return series
    const dateMaps = new Map<string, Map<string, number>>();
    const allSeriesDates: Set<string>[] = [];

    for (const h of holdings) {
      const sym = h.symbol.toUpperCase();
      const raw = datedReturnsBySymbol[sym];
      if (Array.isArray(raw) && raw.length >= 5) {
        const m = new Map<string, number>();
        for (const pt of raw) m.set(pt.date, pt.value);
        dateMaps.set(sym, m);
        allSeriesDates.push(new Set(m.keys()));
      }
    }

    // Align strictly on common trading dates across all fetched equity/commodity/ETF series
    let commonDates: string[] = [];
    if (allSeriesDates.length > 0) {
      commonDates = Array.from(allSeriesDates[0])
        .filter((d) => allSeriesDates.every((set) => set.has(d)))
        .sort();
    }

    const weights = holdings.map((h) => h.marketValue / totalValue);
    const seriesRows: number[][] = holdings.map((h) => {
      const sym = h.symbol.toUpperCase();
      const map = dateMaps.get(sym);
      if (map && commonDates.length >= 5) {
        return commonDates.map((d) => map.get(d) ?? 0);
      }
      // Cash or unavailable asset defaults to 0 daily return (or synthetic zero vector)
      return new Array<number>(Math.max(0, commonDates.length)).fill(0);
    });

    let annualizedPortfolioVolPct = 0;
    let diversificationRatio = 1;
    let shrinkageIntensity = 0;
    let dailyVaR95Pct = 0;
    let dailyCVaR95Pct = 0;
    let historicalMaxDrawdownPct = 0;
    let riskContributions: HoldingRiskContribution[] = [];

    if (commonDates.length >= 5) {
      const cov = this.computeShrinkageCovariance(seriesRows);
      shrinkageIntensity = cov.shrinkageIntensity;
      const Sigma = cov.shrunkCovariance;

      // Compute Sigma * w and portfolio daily variance w^T Sigma w
      const SigmaW = Sigma.map((row) =>
        row.reduce((sum, val, j) => sum + val * weights[j], 0)
      );
      const dailyPortVar = weights.reduce((sum, wi, i) => sum + wi * SigmaW[i], 0);
      const dailyPortStd = Math.sqrt(Math.max(0, dailyPortVar));
      annualizedPortfolioVolPct = Number((dailyPortStd * Math.sqrt(252)).toFixed(2));

      const weightedAvgVol = holdings.reduce((sum, _h, i) => {
        const assetVol = Math.sqrt(Math.max(0, Sigma[i][i]));
        return sum + weights[i] * assetVol;
      }, 0);
      diversificationRatio =
        dailyPortStd > 1e-12
          ? Number(Math.max(1, weightedAvgVol / dailyPortStd).toFixed(3))
          : 1;

      riskContributions = holdings
        .map((h, i) => {
          const assetAnnVol = Number(
            (Math.sqrt(Math.max(0, Sigma[i][i])) * Math.sqrt(252)).toFixed(2)
          );
          const mcr =
            dailyPortStd > 1e-12
              ? Number(((SigmaW[i] / dailyPortStd) * Math.sqrt(252)).toFixed(2))
              : 0;
          const share =
            dailyPortVar > 1e-12
              ? Number((((weights[i] * SigmaW[i]) / dailyPortVar) * 100).toFixed(1))
              : 0;
          return {
            symbol: h.symbol,
            assetClass: h.assetClass,
            weightPct: h.weightPct,
            annualizedVolPct: assetAnnVol,
            marginalRiskContributionPct: mcr,
            riskContributionSharePct: share,
          };
        })
        .sort((a, b) => b.riskContributionSharePct - a.riskContributionSharePct);

      // Reconstruct daily historical portfolio return stream for VaR / CVaR / Max Drawdown
      const portReturns: number[] = commonDates.map((_d, t) =>
        seriesRows.reduce((sum, row, i) => sum + weights[i] * row[t], 0)
      );
      const sorted = [...portReturns].sort((a, b) => a - b);
      dailyVaR95Pct = Number(quantile(sorted, 0.05).toFixed(3));
      const tailCount = Math.max(1, Math.floor(sorted.length * 0.05));
      dailyCVaR95Pct = Number(mean(sorted.slice(0, tailCount)).toFixed(3));

      let nav = 100;
      let peak = 100;
      let maxDd = 0;
      for (const r of portReturns) {
        nav *= 1 + r / 100;
        if (nav > peak) peak = nav;
        const dd = ((nav - peak) / peak) * 100;
        if (dd < maxDd) maxDd = dd;
      }
      historicalMaxDrawdownPct = Number(maxDd.toFixed(2));
    }

    const scenarios =
      params.customScenarios && params.customScenarios.length > 0
        ? params.customScenarios
        : DEFAULT_STRESS_SCENARIOS;

    const stressScenarios: StressScenarioResult[] = scenarios.map((sc) => {
      let dollarImpact = 0;
      for (const h of holdings) {
        const bucket = classifyShockBucket(h.symbol, h.assetClass);
        const shockPct = sc.shocksByCategory[bucket] ?? 0;
        dollarImpact += (h.marketValue * shockPct) / 100;
      }
      const cashDrain =
        (sc.incomeStopMonths ?? 0) * cashFlow.essentialMonthlyOutflows;
      const totalDollarImpact = Number((dollarImpact - cashDrain).toFixed(0));
      const postShockPortfolioUsd = Number(
        Math.max(0, totalValue + totalDollarImpact).toFixed(0)
      );
      const postShockCash = Math.max(0, profile.portfolio.liquidCash - cashDrain);
      const postShockRunwayMonths = Number(
        (postShockCash / Math.max(1, cashFlow.essentialMonthlyOutflows)).toFixed(1)
      );

      return {
        name: sc.name,
        description: sc.description,
        estimatedDollarImpactUsd: totalDollarImpact,
        estimatedPortfolioImpactPct: Number(
          ((totalDollarImpact / totalValue) * 100).toFixed(2)
        ),
        postShockPortfolioUsd,
        postShockRunwayMonths,
        breachesRunwayFloor:
          postShockRunwayMonths < profile.constraints.minEmergencyRunwayMonths,
      };
    });

    const modelAssumptionsAndLimitations: string[] = [
      `Historical lookback sample is ${commonDates.length} aligned trading days — VaR/CVaR estimates only reflect regimes observed in this window and may severely understate tail risk during structural shocks.`,
      "Correlations between equities, gold, and crypto frequently spike toward +1.0 during systemic margin washes, temporarily eroding the modeled diversification ratio.",
      "Non-parametric 95% daily VaR/CVaR does not model overnight gap risk, trading halts, or forced-liquidation slippage; always weight the deterministic stress scenarios alongside VaR.",
    ];
    if (commonDates.length < 40) {
      modelAssumptionsAndLimitations.unshift(
        `SMALL_SAMPLE_WARNING: Only ${commonDates.length} aligned trading days available; covariance & VaR estimates have high estimation error (shrinkage delta=${shrinkageIntensity}).`
      );
    }

    return {
      investorName: profile.displayName,
      totalPortfolioUsd: totalValue,
      alignedTradingDays: commonDates.length,
      shrinkageIntensity,
      annualizedPortfolioVolPct,
      diversificationRatio,
      dailyVaR95Pct,
      dailyCVaR95Pct,
      dailyVaR95Usd: Number(((totalValue * dailyVaR95Pct) / 100).toFixed(0)),
      dailyCVaR95Usd: Number(((totalValue * dailyCVaR95Pct) / 100).toFixed(0)),
      historicalMaxDrawdownPct,
      riskContributions,
      stressScenarios,
      modelAssumptionsAndLimitations,
      methodologyNote:
        "Portfolio variance computed via Ledoit-Wolf constant-correlation shrinkage covariance (w^T Sigma_hat w) on aligned live daily returns, paired with non-parametric 95% VaR/CVaR, wealth liquidity stress tests, and explicit tail-risk caveats.",
    };
  }
}
