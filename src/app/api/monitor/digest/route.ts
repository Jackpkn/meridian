import { NextRequest, NextResponse } from "next/server";
import type { MarketMoveWindow } from "@/core/domain/market";
import {
  InvestmentMemoService,
  type DigestQuoteSummary,
} from "@/core/services/investment-memo.service";
import { OpportunityMonitorService } from "@/core/services/opportunity-monitor.service";
import { getContainer } from "@/infrastructure/container";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";

const monitor = new OpportunityMonitorService();
const memoService = new InvestmentMemoService();
const priceAdapter = new YahooBinancePriceAdapter();

export async function GET(req: NextRequest) {
  const includeLive = req.nextUrl.searchParams.get("live") !== "false";
  const format = (req.nextUrl.searchParams.get("format") || "json").toLowerCase();
  const { investors, decisionLedger } = getContainer();
  const profiles = investors.listProfiles();

  const liveWindows: Record<string, MarketMoveWindow> = {};
  const scannedQuotes: DigestQuoteSummary[] = [];

  if (includeLive) {
    const unique = Array.from(
      new Set(
        profiles.flatMap((p) =>
          p.portfolio.holdings
            .map((h) => h.symbol.toUpperCase())
            .filter((s) => s !== "CASH" && s !== "SGOV")
        )
      )
    ).slice(0, 12);

    const settled = await Promise.allSettled(
      unique.map(async (sym) => ({
        sym,
        win: await priceAdapter.fetchPriceWindow({ symbol: sym, lookbackDays: 30 }),
      }))
    );

    for (const r of settled) {
      if (r.status === "fulfilled") {
        const { sym, win } = r.value;
        liveWindows[sym] = win;
        scannedQuotes.push({
          symbol: sym,
          provider: win.provider,
          endClose: win.endClose,
          returnPct: win.returnPct,
          windowEnd: win.windowEnd,
        });
      }
    }
    scannedQuotes.sort((a, b) => a.returnPct - b.returnPct);
  }

  const alerts = profiles.flatMap((profile) =>
    monitor.scanInvestor({
      profile,
      liveWindows,
      openDecisions: decisionLedger.listDecisions(profile.investorId),
    })
  );

  const digest = memoService.renderThresholdDigest({
    alerts,
    scannedQuotes,
    scannedAt: new Date().toISOString(),
    liveScanned: includeLive,
  });

  if (format === "markdown" || format === "md") {
    return new NextResponse(digest.markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="meridian-wealth-digest.md"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({
    ...digest,
    alerts,
    scannedQuotes,
  });
}
