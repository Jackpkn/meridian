import type { ScopedTool } from "@/core/ports/agent";
import type { MarketPricePort } from "@/core/ports/market";
import { DataQualityGuardService } from "@/core/services/data-quality-guard.service";
import { EconometricsService } from "@/core/services/econometrics.service";

const econometrics = new EconometricsService();
const qualityGuard = new DataQualityGuardService();

/**
 * Live Price, Move Window & Robust MAD Anomaly Tool:
 * Confirms exact move %, peak-to-trough drawdown, dates, and robust MAD z-scores
 * on both daily returns and volume (flagging anomalies as investigation signals, never noise).
 */
export function createMarketPriceTool(pricePort: MarketPricePort): ScopedTool {
  return {
    name: "fetch_market_price_window",
    category: "market_data",
    description:
      "Fetch live daily OHLCV price history and verify exact move %, peak-to-trough drawdown, date window, and robust MAD anomaly z-scores for Gold (GOLD/GC=F/GLD/IAU), Forex (USDJPY/EURUSD/USDINR), Stocks (NVDA/SPY), Bonds (TLT), or Crypto (BTC/ETH/SOL).",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description:
            "Ticker or asset name, e.g. GOLD, GLD, IAU, GC=F, USDJPY, EURUSD, NVDA, SPY, BTC, ETH, DXY.",
        },
        lookback_days: {
          type: "number",
          description:
            "Number of trading/calendar days to inspect (default 30, min 5, max 180).",
        },
      },
      required: ["symbol"],
    },
    async execute(args) {
      const symbol = String(args.symbol || "GLD").trim();
      const lookbackDays = Number(args.lookback_days) || 30;
      const win = await pricePort.fetchPriceWindow({ symbol, lookbackDays });

      const dailyReturns: number[] = [];
      for (let i = 1; i < win.bars.length; i++) {
        const prev = win.bars[i - 1].close;
        const curr = win.bars[i].close;
        if (prev > 0) dailyReturns.push(((curr - prev) / prev) * 100);
      }
      const volumes = win.bars.map((b) => b.volume).filter((v) => v > 0);
      const returnAnomaly = econometrics.madZScore(dailyReturns);
      const volumeAnomaly = econometrics.madZScore(volumes);

      return {
        requestedSymbol: win.requestedSymbol,
        resolvedSymbol: win.resolvedSymbol,
        provider: win.provider,
        currency: win.currency,
        windowStart: win.windowStart,
        windowEnd: win.windowEnd,
        startClose: win.startClose,
        endClose: win.endClose,
        returnPct: win.returnPct,
        peakHigh: win.peakHigh,
        peakDate: win.peakDate,
        troughLow: win.troughLow,
        troughDate: win.troughDate,
        peakToTroughPct: win.peakToTroughPct,
        latestVolume: win.latestVolume,
        averageVolume: win.averageVolume,
        volumeZScore: win.volumeZScore,
        robustReturnAnomaly: returnAnomaly,
        robustVolumeAnomaly: volumeAnomaly,
        dataQualityWarnings: qualityGuard.checkPriceWindow(win),
        recentBars: win.bars.slice(-30),
      };
    },
  };
}
