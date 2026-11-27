import { NextRequest, NextResponse } from "next/server";
import type { MarketMoveWindow } from "@/core/domain/market";
import { LookThroughExposureService } from "@/core/services/lookthrough-exposure.service";
import { MarkToMarketService } from "@/core/services/mark-to-market.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";
import { getContainer } from "@/infrastructure/container";
import { LiveEtfHoldingsAdapter } from "@/infrastructure/market/live-etf-holdings.adapter";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";

const priceAdapter = new YahooBinancePriceAdapter();
const etfAdapter = new LiveEtfHoldingsAdapter();
const mtmService = new MarkToMarketService();
const lookThroughService = new LookThroughExposureService();
const visualBriefService = new VisualBriefService();

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const start = Date.now();
  const { investorId } = await context.params;
  const { investors, suitability } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);

  if (!profile) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: `Investor '${investorId}' not found.` },
      { status: 404 }
    );
  }

  const nonCashSymbols = Array.from(
    new Set(
      profile.portfolio.holdings
        .map((h) => h.symbol.toUpperCase())
        .filter((s) => s !== "CASH")
    )
  );

  const [priceSettled, etfRes] = await Promise.all([
    Promise.allSettled(
      nonCashSymbols.map(async (sym) => ({
        sym,
        win: await priceAdapter.fetchPriceWindow({ symbol: sym, lookbackDays: 30 }),
      }))
    ),
    etfAdapter.fetchForHoldings(nonCashSymbols),
  ]);

  const liveWindows: Record<string, MarketMoveWindow> = {};
  const warnings: string[] = [];

  for (let i = 0; i < priceSettled.length; i++) {
    const r = priceSettled[i];
    if (r.status === "fulfilled") {
      liveWindows[r.value.sym] = r.value.win;
    } else {
      warnings.push(
        `${nonCashSymbols[i]}: ${r.reason instanceof Error ? r.reason.message : "quote fetch failed"}`
      );
    }
  }

  const valuation = mtmService.compute({ profile, liveWindows });
  const cashFlow = suitability.computeCashFlow(valuation.liveProfile);
  const lookThrough = lookThroughService.analyze(
    valuation.liveProfile,
    cashFlow,
    Object.keys(etfRes.map).length > 0 ? etfRes.map : undefined
  );
  const liveGuardrailMetrics = visualBriefService.buildGuardrailMetrics({
    profile: valuation.liveProfile,
    cashFlow,
    globalRules: "",
    investorProfileMarkdown: "",
    skillsMarkdown: "",
    preferencesMarkdown: "",
    goalsMarkdown: "",
    livingMemoryMarkdown: "",
    periodLogMarkdown: "",
    sessionNotesMarkdown: "",
    files: [],
  });

  return NextResponse.json({
    durationMs: Math.max(1, Date.now() - start),
    valuation: {
      ...valuation,
      liveProfile: undefined,
    },
    lookThrough,
    liveGuardrailMetrics,
    liveEtfConstituentsResolved: etfRes.liveResolvedSymbols,
    warnings,
  });
}
