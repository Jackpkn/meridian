import { NextRequest, NextResponse } from "next/server";
import type { MarketMoveWindow } from "@/core/domain/market";
import { OpportunityMonitorService } from "@/core/services/opportunity-monitor.service";
import { getContainer } from "@/infrastructure/container";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";

const monitor = new OpportunityMonitorService();
const priceAdapter = new YahooBinancePriceAdapter();

// Short 5-minute in-memory cache for live monitor scans to avoid redundant market calls
let cachedLiveWindows: {
  fetchedAt: number;
  windows: Record<string, MarketMoveWindow>;
} | null = null;

async function fetchTrackedWindows(
  symbols: string[]
): Promise<Record<string, MarketMoveWindow>> {
  const now = Date.now();
  if (cachedLiveWindows && now - cachedLiveWindows.fetchedAt < 5 * 60 * 1000) {
    return cachedLiveWindows.windows;
  }

  const unique = Array.from(new Set(symbols)).slice(0, 12);
  const settled = await Promise.allSettled(
    unique.map(async (sym) => ({
      sym,
      win: await priceAdapter.fetchPriceWindow({ symbol: sym, lookbackDays: 30 }),
    }))
  );

  const windows: Record<string, MarketMoveWindow> = {};
  for (const r of settled) {
    if (r.status === "fulfilled") {
      windows[r.value.sym] = r.value.win;
    }
  }
  cachedLiveWindows = { fetchedAt: now, windows };
  return windows;
}

export async function GET(req: NextRequest) {
  const includeLive = req.nextUrl.searchParams.get("live") === "true";
  const { investors, decisionLedger } = getContainer();
  const profiles = investors.listProfiles();

  let liveWindows: Record<string, MarketMoveWindow> = {};
  if (includeLive) {
    const trackedSymbols = profiles.flatMap((p) =>
      p.portfolio.holdings
        .map((h) => h.symbol.toUpperCase())
        .filter((s) => s !== "CASH" && s !== "SGOV")
    );
    liveWindows = await fetchTrackedWindows(trackedSymbols);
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
    alertCount: alerts.length,
    alerts,
  });
}
