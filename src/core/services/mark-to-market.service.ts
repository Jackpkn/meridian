import type { InvestorProfile } from "../domain/investor";
import type { MarketMoveWindow } from "../domain/market";

export interface LiveHoldingValuation {
  symbol: string;
  name: string;
  assetClass: string;
  shares: number | null;
  livePrice: number | null;
  provider: string | null;
  windowEnd: string | null;
  return30dPct: number | null;
  snapshotValueUsd: number;
  liveValueUsd: number;
  costBasisUsd: number | null;
  unrealizedPnlUsd: number | null;
  unrealizedPnlPct: number | null;
  snapshotWeightPct: number;
  liveWeightPct: number;
  weightDriftPct: number;
  valuationMethod: "shares_x_live_price" | "cash_par" | "snapshot_fallback";
}

export interface PortfolioMarkToMarketReport {
  investorId: string;
  investorName: string;
  asOfTimestamp: string;
  snapshotTotalUsd: number;
  liveTotalUsd: number;
  totalDeltaVsSnapshotUsd: number;
  totalDeltaVsSnapshotPct: number;
  totalCostBasisUsd: number;
  totalUnrealizedPnlUsd: number;
  totalUnrealizedPnlPct: number;
  liveQuotedCount: number;
  holdings: LiveHoldingValuation[];
  liveProfile: InvestorProfile;
}

/**
 * Pure Domain Mark-to-Market Valuation Engine (zero I/O):
 * Computes real-time portfolio valuation (`shares × livePrice`) alongside unrealized tax-lot P&L,
 * live weight drift vs. static snapshot, and a mark-to-market `InvestorProfile` that can be fed
 * directly into `LookThroughExposureService` and `SuitabilityService`.
 */
export class MarkToMarketService {
  compute(params: {
    profile: InvestorProfile;
    liveWindows: Record<string, MarketMoveWindow>;
  }): PortfolioMarkToMarketReport {
    const { profile, liveWindows } = params;
    const now = new Date().toISOString();

    let liveTotalUsd = 0;
    let totalCostBasisUsd = 0;
    let totalInvestedLiveUsd = 0;
    let liveQuotedCount = 0;

    const rawRows = profile.portfolio.holdings.map((h) => {
      const sym = h.symbol.toUpperCase();
      if (sym === "CASH") {
        liveTotalUsd += h.marketValue;
        return {
          holding: h,
          livePrice: 1,
          provider: "cash",
          windowEnd: now.slice(0, 10),
          return30dPct: 0,
          liveValueUsd: h.marketValue,
          valuationMethod: "cash_par" as const,
        };
      }

      const win = liveWindows[sym];
      if (win && typeof h.shares === "number" && h.shares > 0 && win.endClose > 0) {
        const liveVal = Number((h.shares * win.endClose).toFixed(2));
        liveTotalUsd += liveVal;
        liveQuotedCount += 1;
        if (typeof h.costBasisUsd === "number") {
          totalCostBasisUsd += h.costBasisUsd;
          totalInvestedLiveUsd += liveVal;
        }
        return {
          holding: h,
          livePrice: win.endClose,
          provider: win.provider,
          windowEnd: win.windowEnd,
          return30dPct: win.returnPct,
          liveValueUsd: liveVal,
          valuationMethod: "shares_x_live_price" as const,
        };
      }

      liveTotalUsd += h.marketValue;
      if (typeof h.costBasisUsd === "number") {
        totalCostBasisUsd += h.costBasisUsd;
        totalInvestedLiveUsd += h.marketValue;
      }
      return {
        holding: h,
        livePrice: win?.endClose ?? null,
        provider: win?.provider ?? null,
        windowEnd: win?.windowEnd ?? null,
        return30dPct: win?.returnPct ?? null,
        liveValueUsd: h.marketValue,
        valuationMethod: "snapshot_fallback" as const,
      };
    });

    const denom = Math.max(1, liveTotalUsd);
    const holdings: LiveHoldingValuation[] = rawRows.map((row) => {
      const h = row.holding;
      const liveWeightPct = Number(((row.liveValueUsd / denom) * 100).toFixed(2));
      const weightDriftPct = Number((liveWeightPct - h.weightPct).toFixed(2));
      const unrealizedPnlUsd =
        typeof h.costBasisUsd === "number"
          ? Number((row.liveValueUsd - h.costBasisUsd).toFixed(2))
          : null;
      const unrealizedPnlPct =
        typeof h.costBasisUsd === "number" && h.costBasisUsd > 0 && unrealizedPnlUsd !== null
          ? Number(((unrealizedPnlUsd / h.costBasisUsd) * 100).toFixed(2))
          : null;

      return {
        symbol: h.symbol,
        name: h.name,
        assetClass: h.assetClass,
        shares: h.shares ?? null,
        livePrice: row.livePrice,
        provider: row.provider,
        windowEnd: row.windowEnd,
        return30dPct: row.return30dPct,
        snapshotValueUsd: h.marketValue,
        liveValueUsd: row.liveValueUsd,
        costBasisUsd: h.costBasisUsd ?? null,
        unrealizedPnlUsd,
        unrealizedPnlPct,
        snapshotWeightPct: h.weightPct,
        liveWeightPct,
        weightDriftPct,
        valuationMethod: row.valuationMethod,
      };
    });

    const snapshotTotalUsd = profile.portfolio.totalValue;
    const totalDeltaVsSnapshotUsd = Number((liveTotalUsd - snapshotTotalUsd).toFixed(2));
    const totalDeltaVsSnapshotPct =
      snapshotTotalUsd > 0
        ? Number(((totalDeltaVsSnapshotUsd / snapshotTotalUsd) * 100).toFixed(2))
        : 0;
    const totalUnrealizedPnlUsd = Number(
      (totalInvestedLiveUsd - totalCostBasisUsd).toFixed(2)
    );
    const totalUnrealizedPnlPct =
      totalCostBasisUsd > 0
        ? Number(((totalUnrealizedPnlUsd / totalCostBasisUsd) * 100).toFixed(2))
        : 0;

    const liveProfile: InvestorProfile = {
      ...profile,
      portfolio: {
        ...profile.portfolio,
        totalValue: Number(liveTotalUsd.toFixed(2)),
        holdings: profile.portfolio.holdings.map((h, i) => ({
          ...h,
          marketValue: holdings[i].liveValueUsd,
          weightPct: Number(holdings[i].liveWeightPct.toFixed(1)),
        })),
      },
    };

    return {
      investorId: profile.investorId,
      investorName: profile.displayName,
      asOfTimestamp: now,
      snapshotTotalUsd,
      liveTotalUsd: Number(liveTotalUsd.toFixed(2)),
      totalDeltaVsSnapshotUsd,
      totalDeltaVsSnapshotPct,
      totalCostBasisUsd: Number(totalCostBasisUsd.toFixed(2)),
      totalUnrealizedPnlUsd,
      totalUnrealizedPnlPct,
      liveQuotedCount,
      holdings,
      liveProfile,
    };
  }
}
