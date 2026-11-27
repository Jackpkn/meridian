import type { CashFlowCapacity, InvestorProfile } from "../domain/investor";

export interface EtfConstituentWeight {
  symbol: string;
  name: string;
  sector: string;
  weightPct: number; // 0..100 inside the ETF
}

export interface LookThroughIssuerExposure {
  symbol: string;
  name: string;
  sector: string;
  directUsd: number;
  indirectViaEtfsUsd: number;
  totalUsd: number;
  totalWeightPct: number;
  sources: string[];
  breachesSingleStockCap: boolean;
}

export interface LookThroughSectorExposure {
  sector: string;
  totalUsd: number;
  weightPct: number;
}

export interface RiskCapacityAssessment {
  statedRiskTolerance: string;
  financialRiskCapacity: "High" | "Moderate" | "Constrained";
  runwaySurplusMonths: number;
  monthlySurplusRatioPct: number;
  debtServiceRatioPct: number;
  capacitySummary: string;
}

export interface FundLookThroughCoverage {
  symbol: string;
  source: "live_override" | "nport_reference" | "unmapped_fund";
  asOfDate: string;
  mappedWeightPct: number;
  unmappedRemainderPct: number;
}

export interface LookThroughReport {
  investorName: string;
  totalPortfolioUsd: number;
  issuerExposures: LookThroughIssuerExposure[];
  sectorExposures: LookThroughSectorExposure[];
  hiddenConcentrationAlerts: string[];
  riskCapacity: RiskCapacityAssessment;
  liquidityTiers: {
    immediateCashPct: number;
    liquidEtfAndTreasuryPct: number;
    highVolDigitalPct: number;
  };
  /** Discloses per-ETF / mutual-fund look-through completeness % and constituent freshness date. */
  fundCoverage: FundLookThroughCoverage[];
  portfolioLookThroughCoveragePct: number;
  methodologyNote: string;
}

/**
 * Reference SEC Form N-PORT ETF constituent weights (major top positions + remainder bucket).
 * Callers can pass `etfConstituentsOverride` to inject live broker / Form N-PORT weights dynamically.
 */
const DEFAULT_NPORT_ETF_CATALOG: Record<string, EtfConstituentWeight[]> = {
  QQQM: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 8.9 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 8.6 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 7.9 },
    { symbol: "AVGO", name: "Broadcom Inc", sector: "Semiconductors & AI", weightPct: 5.2 },
    { symbol: "AMZN", name: "Amazon.com Inc", sector: "Technology & AI", weightPct: 5.1 },
    { symbol: "META", name: "Meta Platforms", sector: "Technology & AI", weightPct: 4.1 },
    { symbol: "GOOGL", name: "Alphabet Inc", sector: "Technology & AI", weightPct: 4.9 },
    { symbol: "TSLA", name: "Tesla Inc", sector: "Consumer & Auto", weightPct: 3.2 },
    { symbol: "QQQM_OTHER", name: "Nasdaq-100 Other Constituents", sector: "Technology & AI", weightPct: 52.1 },
  ],
  QQQ: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 8.9 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 8.6 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 7.9 },
    { symbol: "AVGO", name: "Broadcom Inc", sector: "Semiconductors & AI", weightPct: 5.2 },
    { symbol: "AMZN", name: "Amazon.com Inc", sector: "Technology & AI", weightPct: 5.1 },
    { symbol: "GOOGL", name: "Alphabet Inc", sector: "Technology & AI", weightPct: 4.9 },
    { symbol: "QQQ_OTHER", name: "Nasdaq-100 Other Constituents", sector: "Technology & AI", weightPct: 59.4 },
  ],
  SPY: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "AMZN", name: "Amazon.com Inc", sector: "Technology & AI", weightPct: 3.9 },
    { symbol: "META", name: "Meta Platforms", sector: "Technology & AI", weightPct: 2.6 },
    { symbol: "SPY_OTHER", name: "S&P 500 Diversified Remainder", sector: "Broad US Equity", weightPct: 73.5 },
  ],
  VOO: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "VOO_OTHER", name: "S&P 500 Diversified Remainder", sector: "Broad US Equity", weightPct: 80.0 },
  ],
  SMH: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 20.5 },
    { symbol: "TSM", name: "Taiwan Semiconductor", sector: "Semiconductors & AI", weightPct: 12.8 },
    { symbol: "AVGO", name: "Broadcom Inc", sector: "Semiconductors & AI", weightPct: 8.4 },
    { symbol: "AMD", name: "Advanced Micro Devices", sector: "Semiconductors & AI", weightPct: 5.1 },
    { symbol: "SMH_OTHER", name: "Other Semiconductor Constituents", sector: "Semiconductors & AI", weightPct: 53.2 },
  ],
  SCHD: [
    { symbol: "AVGO", name: "Broadcom Inc", sector: "Semiconductors & AI", weightPct: 4.1 },
    { symbol: "SCHD_VALUE", name: "US Dividend Equity Basket", sector: "Dividend & Value Equity", weightPct: 95.9 },
  ],
  VTI: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 5.9 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.1 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 5.5 },
    { symbol: "AMZN", name: "Amazon.com Inc", sector: "Technology & AI", weightPct: 3.4 },
    { symbol: "VTI_OTHER", name: "Total US Stock Market Remainder", sector: "Broad US Equity", weightPct: 79.1 },
  ],
  IVV: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "IVV_OTHER", name: "S&P 500 Diversified Remainder", sector: "Broad US Equity", weightPct: 80.0 },
  ],
  SOXX: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 9.2 },
    { symbol: "AVGO", name: "Broadcom Inc", sector: "Semiconductors & AI", weightPct: 8.6 },
    { symbol: "AMD", name: "Advanced Micro Devices", sector: "Semiconductors & AI", weightPct: 7.4 },
    { symbol: "TSM", name: "Taiwan Semiconductor", sector: "Semiconductors & AI", weightPct: 4.3 },
    { symbol: "SOXX_OTHER", name: "Semiconductor Index Remainder", sector: "Semiconductors & AI", weightPct: 70.5 },
  ],
  // Mutual funds (S&P 500 index funds: Vanguard VFIAX, Fidelity FXAIX, Schwab SWPPX)
  VFIAX: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "VFIAX_OTHER", name: "S&P 500 Mutual Fund Remainder", sector: "Broad US Equity", weightPct: 80.0 },
  ],
  FXAIX: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "FXAIX_OTHER", name: "S&P 500 Mutual Fund Remainder", sector: "Broad US Equity", weightPct: 80.0 },
  ],
  SWPPX: [
    { symbol: "NVDA", name: "NVIDIA Corp", sector: "Semiconductors & AI", weightPct: 6.8 },
    { symbol: "AAPL", name: "Apple Inc", sector: "Technology & AI", weightPct: 6.9 },
    { symbol: "MSFT", name: "Microsoft Corp", sector: "Technology & AI", weightPct: 6.3 },
    { symbol: "SWPPX_OTHER", name: "S&P 500 Mutual Fund Remainder", sector: "Broad US Equity", weightPct: 80.0 },
  ],
};

const NPORT_REFERENCE_AS_OF = "2026-09-30";

function inferSectorFromHolding(symbol: string, assetClass: string): string {
  const sym = symbol.toUpperCase();
  const cls = assetClass.toLowerCase();
  if (["NVDA", "AMD", "TSM", "AVGO", "SMH", "SOXX"].includes(sym)) {
    return "Semiconductors & AI";
  }
  if (cls.includes("crypto") || cls.includes("digital") || ["BTC", "ETH", "SOL"].includes(sym)) {
    return "Digital Assets";
  }
  if (cls.includes("commod") || ["GLD", "IAU", "SLV"].includes(sym)) {
    return "Precious Metals / Gold";
  }
  if (cls.includes("cash") || sym === "CASH" || sym === "SGOV") {
    return "US Treasuries & Cash";
  }
  if (cls.includes("inflation") || sym === "SCHP") {
    return "Inflation-Linked Treasuries";
  }
  if (cls.includes("fixed") || sym === "VTEB" || sym === "TLT") {
    return "Fixed Income & Bonds";
  }
  return "Broad US Equity";
}

function isAggregateRemainderBucket(symbol: string): boolean {
  return symbol.includes("_OTHER") || symbol.includes("_VALUE");
}

/**
 * Pure Domain Service (Zero I/O):
 * 1. Performs ETF Look-Through Concentration Analysis (direct shares + indirect ETF slices)
 * 2. Detects hidden single-issuer cap breaches & stacked sector/theme concentration
 * 3. Separates psychological Risk Tolerance from objective Financial Risk Capacity
 */
export class LookThroughExposureService {
  analyze(
    profile: InvestorProfile,
    cashFlow: CashFlowCapacity,
    etfConstituentsOverride?: Record<string, EtfConstituentWeight[]>
  ): LookThroughReport {
    const catalog: Record<string, EtfConstituentWeight[]> = {
      ...DEFAULT_NPORT_ETF_CATALOG,
      ...(etfConstituentsOverride ?? {}),
    };

    const totalPortfolioUsd = Math.max(1, profile.portfolio.totalValue);
    const issuerMap = new Map<
      string,
      {
        symbol: string;
        name: string;
        sector: string;
        directUsd: number;
        indirectViaEtfsUsd: number;
        sources: Set<string>;
      }
    >();
    const sectorMap = new Map<string, number>();
    const fundCoverage: FundLookThroughCoverage[] = [];
    const todayIso = new Date().toISOString().slice(0, 10);

    let immediateCashUsd = 0;
    let highVolDigitalUsd = 0;
    let coveredPortfolioUsd = 0;

    const addSector = (sector: string, usd: number) => {
      sectorMap.set(sector, (sectorMap.get(sector) ?? 0) + usd);
    };

    for (const h of profile.portfolio.holdings) {
      const sym = h.symbol.toUpperCase();
      const clsLower = h.assetClass.toLowerCase();
      if (clsLower.includes("cash") || sym === "CASH") {
        immediateCashUsd += h.marketValue;
      } else if (
        clsLower.includes("crypto") ||
        clsLower.includes("digital") ||
        ["BTC", "ETH", "SOL"].includes(sym)
      ) {
        highVolDigitalUsd += h.marketValue;
      }

      const constituents = catalog[sym];
      if (constituents && constituents.length > 0) {
        const isLiveOverride = Boolean(etfConstituentsOverride?.[sym]);
        let mappedPct = 0;
        for (const c of constituents) {
          const sliceUsd = (h.marketValue * c.weightPct) / 100;
          addSector(c.sector, sliceUsd);
          if (isAggregateRemainderBucket(c.symbol)) continue;
          mappedPct += c.weightPct;

          const existing = issuerMap.get(c.symbol) ?? {
            symbol: c.symbol,
            name: c.name,
            sector: c.sector,
            directUsd: 0,
            indirectViaEtfsUsd: 0,
            sources: new Set<string>(),
          };
          existing.indirectViaEtfsUsd += sliceUsd;
          existing.sources.add(`${sym} (${c.weightPct}%)`);
          issuerMap.set(c.symbol, existing);
        }
        const clampedMapped = Number(Math.min(100, mappedPct).toFixed(1));
        const unmappedRem = Number(Math.max(0, 100 - clampedMapped).toFixed(1));
        coveredPortfolioUsd += (h.marketValue * clampedMapped) / 100;
        fundCoverage.push({
          symbol: sym,
          source: isLiveOverride ? "live_override" : "nport_reference",
          asOfDate: isLiveOverride ? todayIso : NPORT_REFERENCE_AS_OF,
          mappedWeightPct: clampedMapped,
          unmappedRemainderPct: unmappedRem,
        });
      } else {
        const sector = inferSectorFromHolding(sym, h.assetClass);
        addSector(sector, h.marketValue);
        const isFundOrEtf =
          /etf|fund|trust|index/i.test(h.name) &&
          !clsLower.includes("fixed") &&
          !clsLower.includes("inflation") &&
          !clsLower.includes("commod");
        if (isFundOrEtf) {
          fundCoverage.push({
            symbol: sym,
            source: "unmapped_fund",
            asOfDate: "n/a",
            mappedWeightPct: 0,
            unmappedRemainderPct: 100,
          });
        } else {
          coveredPortfolioUsd += h.marketValue;
        }
        const isSingleOrAsset =
          clsLower.includes("single") ||
          clsLower.includes("crypto") ||
          clsLower.includes("digital") ||
          clsLower.includes("commod");
        if (isSingleOrAsset) {
          const existing = issuerMap.get(sym) ?? {
            symbol: sym,
            name: h.name,
            sector,
            directUsd: 0,
            indirectViaEtfsUsd: 0,
            sources: new Set<string>(),
          };
          existing.directUsd += h.marketValue;
          existing.sources.add(`Direct (${h.weightPct}%)`);
          issuerMap.set(sym, existing);
        }
      }
    }

    const singleCap = profile.constraints.maxSingleStockPct;
    const issuerExposures: LookThroughIssuerExposure[] = Array.from(
      issuerMap.values()
    )
      .map((entry) => {
        const totalUsd = Number((entry.directUsd + entry.indirectViaEtfsUsd).toFixed(0));
        const totalWeightPct = Number(((totalUsd / totalPortfolioUsd) * 100).toFixed(2));
        const isNonEquityAsset =
          entry.sector === "Digital Assets" ||
          entry.sector === "Precious Metals / Gold";
        const breachesSingleStockCap =
          !isNonEquityAsset && totalWeightPct > singleCap;
        return {
          symbol: entry.symbol,
          name: entry.name,
          sector: entry.sector,
          directUsd: Number(entry.directUsd.toFixed(0)),
          indirectViaEtfsUsd: Number(entry.indirectViaEtfsUsd.toFixed(0)),
          totalUsd,
          totalWeightPct,
          sources: Array.from(entry.sources),
          breachesSingleStockCap,
        };
      })
      .sort((a, b) => b.totalWeightPct - a.totalWeightPct);

    const sectorExposures: LookThroughSectorExposure[] = Array.from(
      sectorMap.entries()
    )
      .map(([sector, usd]) => ({
        sector,
        totalUsd: Number(usd.toFixed(0)),
        weightPct: Number(((usd / totalPortfolioUsd) * 100).toFixed(2)),
      }))
      .sort((a, b) => b.weightPct - a.weightPct);

    const hiddenConcentrationAlerts: string[] = [];
    for (const iss of issuerExposures) {
      if (iss.breachesSingleStockCap && iss.indirectViaEtfsUsd > 0) {
        const directPct = Number(((iss.directUsd / totalPortfolioUsd) * 100).toFixed(2));
        const indirectPct = Number(
          ((iss.indirectViaEtfsUsd / totalPortfolioUsd) * 100).toFixed(2)
        );
        hiddenConcentrationAlerts.push(
          `HIDDEN_CAP_BREACH: True look-through ${iss.symbol} exposure is ${iss.totalWeightPct}% (${directPct}% direct + ${indirectPct}% indirect via ETFs), exceeding the ${singleCap}% single-stock cap by +${(iss.totalWeightPct - singleCap).toFixed(2)}%.`
        );
      } else if (iss.breachesSingleStockCap) {
        hiddenConcentrationAlerts.push(
          `SINGLE_STOCK_BREACH: ${iss.symbol} exposure (${iss.totalWeightPct}%) exceeds the ${singleCap}% single-stock cap.`
        );
      }
    }

    // Check combined Tech + Semiconductors look-through cluster
    const techAndSemiPct = Number(
      sectorExposures
        .filter((s) => /technology|semiconductor/i.test(s.sector))
        .reduce((sum, s) => sum + s.weightPct, 0)
        .toFixed(2)
    );
    if (techAndSemiPct >= 45) {
      hiddenConcentrationAlerts.push(
        `SECTOR_CLUSTER: Combined Technology & Semiconductors look-through weight is ${techAndSemiPct}% of total portfolio.`
      );
    }

    // Separate Risk Tolerance (psychological) from Risk Capacity (objective financial cushion)
    const runwaySurplusMonths = Number(
      (
        cashFlow.emergencyRunwayMonths -
        profile.constraints.minEmergencyRunwayMonths
      ).toFixed(1)
    );
    const monthlySurplusRatioPct = Number(
      (
        (cashFlow.monthlyInvestableSurplus /
          Math.max(1, cashFlow.monthlyNetIncome)) *
        100
      ).toFixed(1)
    );
    const debtServiceRatioPct = Number(
      (
        (profile.outflows.debtAndMortgage /
          Math.max(1, cashFlow.monthlyNetIncome)) *
        100
      ).toFixed(1)
    );

    const financialRiskCapacity: RiskCapacityAssessment["financialRiskCapacity"] =
      runwaySurplusMonths >= 4 &&
      monthlySurplusRatioPct >= 20 &&
      debtServiceRatioPct <= 15
        ? "High"
        : runwaySurplusMonths >= 1 &&
            monthlySurplusRatioPct >= 10 &&
            debtServiceRatioPct <= 30
          ? "Moderate"
          : "Constrained";

    const capacitySummary =
      `Stated tolerance is "${profile.riskProfile}", while objective financial risk capacity is ${financialRiskCapacity} ` +
      `(runway ${cashFlow.emergencyRunwayMonths} mo vs ${profile.constraints.minEmergencyRunwayMonths} mo floor, ` +
      `${monthlySurplusRatioPct}% monthly investable surplus, ${debtServiceRatioPct}% debt service ratio).`;

    const immediateCashPct = Number(
      ((immediateCashUsd / totalPortfolioUsd) * 100).toFixed(1)
    );
    const highVolDigitalPct = Number(
      ((highVolDigitalUsd / totalPortfolioUsd) * 100).toFixed(1)
    );
    const liquidEtfAndTreasuryPct = Number(
      Math.max(0, 100 - immediateCashPct - highVolDigitalPct).toFixed(1)
    );

    const portfolioLookThroughCoveragePct = Number(
      Math.min(100, (coveredPortfolioUsd / totalPortfolioUsd) * 100).toFixed(1)
    );

    return {
      investorName: profile.displayName,
      totalPortfolioUsd,
      issuerExposures: issuerExposures.slice(0, 12),
      sectorExposures,
      hiddenConcentrationAlerts,
      riskCapacity: {
        statedRiskTolerance: profile.riskProfile,
        financialRiskCapacity,
        runwaySurplusMonths,
        monthlySurplusRatioPct,
        debtServiceRatioPct,
        capacitySummary,
      },
      liquidityTiers: {
        immediateCashPct,
        liquidEtfAndTreasuryPct,
        highVolDigitalPct,
      },
      fundCoverage,
      portfolioLookThroughCoveragePct,
      methodologyNote:
        `Look-through maps ${portfolioLookThroughCoveragePct}% of total portfolio dollars to explicit underlying issuers/cash; remaining ETF/mutual-fund tails are disclosed in fundCoverage with exact source and as-of date.`,
    };
  }
}
