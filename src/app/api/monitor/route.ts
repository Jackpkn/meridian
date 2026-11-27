import { NextRequest, NextResponse } from "next/server";
import type { MarketMoveWindow } from "@/core/domain/market";
import { OpportunityMonitorService } from "@/core/services/opportunity-monitor.service";
import { getContainer } from "@/infrastructure/container";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";

const monitor = new OpportunityMonitorService();
const priceAdapter = new YahooBinancePriceAdapter();

export interface LiveTickerQuoteSummary {
  symbol: string;
  resolvedSymbol: string;
  provider: string;
  endClose: number;
  returnPct: number;
  peakToTroughPct: number;
  windowStart: string;
  windowEnd: string;
}

async function fetchTrackedWindows(symbols: string[]): Promise<{
  windows: Record<string, MarketMoveWindow>;
  snapshots: LiveTickerQuoteSummary[];
  warnings: string[];
  durationMs: number;
}> {
  const start = Date.now();
  const unique = Array.from(new Set(symbols)).slice(0, 12);
  const settled = await Promise.allSettled(
    unique.map(async (sym) => ({
      sym,
      win: await priceAdapter.fetchPriceWindow({ symbol: sym, lookbackDays: 30 }),
    }))
  );

  const windows: Record<string, MarketMoveWindow> = {};
  const snapshots: LiveTickerQuoteSummary[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < settled.length; i++) {
    const r = settled[i];
    if (r.status === "fulfilled") {
      const { sym, win } = r.value;
      windows[sym] = win;
      snapshots.push({
        symbol: sym,
        resolvedSymbol: win.resolvedSymbol,
        provider: win.provider,
        endClose: win.endClose,
        returnPct: win.returnPct,
        peakToTroughPct: win.peakToTroughPct,
        windowStart: win.windowStart,
        windowEnd: win.windowEnd,
      });
    } else {
      warnings.push(
        `${unique[i]}: ${r.reason instanceof Error ? r.reason.message : "quote fetch failed"}`
      );
    }
  }

  snapshots.sort((a, b) => a.returnPct - b.returnPct);
  return {
    windows,
    snapshots,
    warnings,
    durationMs: Math.max(1, Date.now() - start),
  };
}

export async function GET(req: NextRequest) {
  const includeLive = req.nextUrl.searchParams.get("live") === "true";
  const { investors, decisionLedger } = getContainer();
  const profiles = investors.listProfiles();

  let liveWindows: Record<string, MarketMoveWindow> = {};
  let scannedQuotes: LiveTickerQuoteSummary[] = [];
  let fetchWarnings: string[] = [];
  let scanDurationMs = 0;

  if (includeLive) {
    const trackedSymbols = profiles.flatMap((p) =>
      p.portfolio.holdings
        .map((h) => h.symbol.toUpperCase())
        .filter((s) => s !== "CASH" && s !== "SGOV")
    );
    const live = await fetchTrackedWindows(trackedSymbols);
    liveWindows = live.windows;
    scannedQuotes = live.snapshots;
    fetchWarnings = live.warnings;
    scanDurationMs = live.durationMs;
  }

  const alerts = profiles.flatMap((profile) =>
    monitor.scanInvestor({
      profile,
      liveWindows,
      openDecisions: decisionLedger.listDecisions(profile.investorId),
    })
  );

  return NextResponse.json({
    liveScanned: includeLive,
    scannedAt: new Date().toISOString(),
    scanDurationMs,
    scannedQuotes,
    fetchWarnings,
    alertCount: alerts.length,
    alerts,
  });
}
