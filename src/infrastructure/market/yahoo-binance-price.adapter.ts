import { mean, sampleStandardDeviation } from "simple-statistics";
import type { MarketMoveWindow, PriceBar } from "@/core/domain/market";
import type { MarketPricePort } from "@/core/ports/market";

const CRYPTO_PAIRS: Record<string, string> = {
  BTC: "BTCUSDT",
  "BTC-USD": "BTCUSDT",
  BITCOIN: "BTCUSDT",
  ETH: "ETHUSDT",
  "ETH-USD": "ETHUSDT",
  ETHEREUM: "ETHUSDT",
  SOL: "SOLUSDT",
  "SOL-USD": "SOLUSDT",
};

const SYMBOL_ALIASES: Record<string, string> = {
  GOLD: "GC=F",
  XAU: "GC=F",
  "XAU/USD": "GC=F",
  XAUUSD: "GC=F",
  SILVER: "SI=F",
  OIL: "CL=F",
  WTI: "CL=F",
  BRENT: "BZ=F",
  COPPER: "HG=F",
  NATGAS: "NG=F",
  DXY: "DX-Y.NYB",
  VIX: "^VIX",
  US10Y: "^TNX",
  // Major Forex pairs (standard & slash notation)
  EURUSD: "EURUSD=X",
  "EUR/USD": "EURUSD=X",
  USDJPY: "JPY=X",
  "USD/JPY": "JPY=X",
  GBPUSD: "GBPUSD=X",
  "GBP/USD": "GBPUSD=X",
  USDINR: "INR=X",
  "USD/INR": "INR=X",
  USDCNY: "CNY=X",
  "USD/CNY": "CNY=X",
  AUDUSD: "AUDUSD=X",
  "AUD/USD": "AUDUSD=X",
  USDCHF: "CHF=X",
  "USD/CHF": "CHF=X",
};

function summarizeBars(params: {
  requestedSymbol: string;
  resolvedSymbol: string;
  provider: string;
  currency: string;
  lookbackDays: number;
  priceBasis: "adjusted_total_return" | "spot_close";
  bars: PriceBar[];
}): MarketMoveWindow {
  const { bars } = params;
  if (bars.length === 0) {
    throw new Error(`No price bars returned for ${params.resolvedSymbol}`);
  }
  const first = bars[0];
  const last = bars[bars.length - 1];
  const returnPct = Number(
    (((last.close - first.close) / Math.max(1e-9, first.close)) * 100).toFixed(2)
  );

  let peak = bars[0];
  let trough = bars[0];
  let maxDrawdown = 0;
  let runningPeak = bars[0];

  for (const bar of bars) {
    if (bar.high > peak.high) peak = bar;
    if (bar.low < trough.low) trough = bar;
    if (bar.high > runningPeak.high) runningPeak = bar;
    const dd = ((bar.low - runningPeak.high) / Math.max(1e-9, runningPeak.high)) * 100;
    if (dd < maxDrawdown) maxDrawdown = dd;
  }

  const volumes = bars.map((b) => b.volume).filter((v) => v > 0);
  const avgVol = volumes.length > 0 ? mean(volumes) : 0;
  const stdVol = volumes.length > 1 ? sampleStandardDeviation(volumes) : 0;
  const latestVol = last.volume;
  const volumeZScore =
    stdVol > 1e-9 ? Number(((latestVol - avgVol) / stdVol).toFixed(2)) : 0;

  return {
    requestedSymbol: params.requestedSymbol,
    resolvedSymbol: params.resolvedSymbol,
    provider: params.provider,
    currency: params.currency,
    lookbackDays: params.lookbackDays,
    windowStart: first.date,
    windowEnd: last.date,
    startClose: Number(first.close.toFixed(4)),
    endClose: Number(last.close.toFixed(4)),
    returnPct,
    peakHigh: Number(peak.high.toFixed(4)),
    peakDate: peak.date,
    troughLow: Number(trough.low.toFixed(4)),
    troughDate: trough.date,
    peakToTroughPct: Number(maxDrawdown.toFixed(2)),
    latestVolume: Math.round(latestVol),
    averageVolume: Math.round(avgVol),
    volumeZScore,
    priceBasis: params.priceBasis,
    fetchedAt: new Date().toISOString(),
    bars,
  };
}

/**
 * Live zero-key MarketPricePort implementation:
 * - Crypto: Binance public daily klines API
 * - Gold / Commodities / ETFs / Equities: Yahoo Finance v8 chart API (with Stooq CSV fallback)
 */
export class YahooBinancePriceAdapter implements MarketPricePort {
  readonly providerName = "Yahoo Finance / Binance Public Market Feed";

  async fetchPriceWindow(params: {
    symbol: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<MarketMoveWindow> {
    const clean = params.symbol.trim().toUpperCase();
    const days = Math.min(365, Math.max(5, Math.round(params.lookbackDays)));

    if (CRYPTO_PAIRS[clean]) {
      return this.fetchBinance(clean, CRYPTO_PAIRS[clean], days, params.signal);
    }

    const yahooSymbol = SYMBOL_ALIASES[clean] ?? clean;
    try {
      return await this.fetchYahoo(clean, yahooSymbol, days, params.signal);
    } catch (yahooErr) {
      // Fallback for US ETFs/equities via Stooq CSV if Yahoo rate-limits
      const stooqSymbol = yahooSymbol.includes("=")
        ? "gld.us"
        : `${yahooSymbol.toLowerCase()}.us`;
      try {
        return await this.fetchStooq(clean, stooqSymbol, days, params.signal);
      } catch {
        throw yahooErr;
      }
    }
  }

  private async fetchBinance(
    requestedSymbol: string,
    pair: string,
    days: number,
    signal?: AbortSignal
  ): Promise<MarketMoveWindow> {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=1d&limit=${days}`;
    const res = await fetch(url, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`Binance HTTP ${res.status} for ${pair}`);
    const rows = (await res.json()) as Array<
      [number, string, string, string, string, string]
    >;

    const bars: PriceBar[] = rows.map((r) => ({
      date: new Date(r[0]).toISOString().slice(0, 10),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
    }));

    return summarizeBars({
      requestedSymbol,
      resolvedSymbol: pair,
      provider: "Binance Public API",
      currency: "USD",
      lookbackDays: days,
      priceBasis: "spot_close",
      bars,
    });
  }

  private async fetchYahoo(
    requestedSymbol: string,
    symbol: string,
    days: number,
    signal?: AbortSignal
  ): Promise<MarketMoveWindow> {
    const range = days <= 30 ? "1mo" : days <= 90 ? "3mo" : days <= 180 ? "6mo" : "1y";
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
    const res = await fetch(url, {
      signal,
      cache: "no-store",
      headers: {
        "User-Agent": "MeridianFinancialIntelligence/1.0",
        Accept: "application/json",
      },
    });
    if (!res.ok) throw new Error(`Yahoo Finance HTTP ${res.status} for ${symbol}`);

    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { currency?: string };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
            adjclose?: Array<{
              adjclose?: Array<number | null>;
            }>;
          };
        }>;
      };
    };

    const result = json.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const quote = result?.indicators?.quote?.[0];
    const adjCloses = result?.indicators?.adjclose?.[0]?.adjclose;
    if (!result || !quote || timestamps.length === 0) {
      throw new Error(`Empty Yahoo chart response for ${symbol}`);
    }

    let usedAdjusted = false;
    const bars: PriceBar[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const rawClose = quote.close?.[i];
      if (rawClose === null || rawClose === undefined || !Number.isFinite(rawClose)) continue;
      const adj = adjCloses?.[i];
      const hasAdj = typeof adj === "number" && Number.isFinite(adj) && adj > 0 && rawClose > 0;
      const factor = hasAdj ? adj / rawClose : 1;
      if (hasAdj) usedAdjusted = true;
      const effectiveClose = hasAdj ? adj : rawClose;
      bars.push({
        date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
        open: Number(((quote.open?.[i] ?? rawClose) * factor).toFixed(4)),
        high: Number(((quote.high?.[i] ?? rawClose) * factor).toFixed(4)),
        low: Number(((quote.low?.[i] ?? rawClose) * factor).toFixed(4)),
        close: Number(effectiveClose.toFixed(4)),
        volume: Math.max(0, Number(quote.volume?.[i] ?? 0)),
      });
    }

    return summarizeBars({
      requestedSymbol,
      resolvedSymbol: symbol,
      provider: "Yahoo Finance Chart API",
      currency: result.meta?.currency ?? "USD",
      lookbackDays: days,
      priceBasis: usedAdjusted ? "adjusted_total_return" : "spot_close",
      bars: bars.slice(-days),
    });
  }

  private async fetchStooq(
    requestedSymbol: string,
    symbol: string,
    days: number,
    signal?: AbortSignal
  ): Promise<MarketMoveWindow> {
    const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(symbol)}&i=d`;
    const res = await fetch(url, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`Stooq HTTP ${res.status} for ${symbol}`);
    const csv = await res.text();
    const lines = csv.trim().split("\n").slice(1);
    const bars: PriceBar[] = [];

    for (const line of lines) {
      const [date, open, high, low, close, vol] = line.split(",");
      const c = Number(close);
      if (!date || !Number.isFinite(c)) continue;
      bars.push({
        date: date.trim(),
        open: Number(open) || c,
        high: Number(high) || c,
        low: Number(low) || c,
        close: c,
        volume: Math.max(0, Number(vol) || 0),
      });
    }

    return summarizeBars({
      requestedSymbol,
      resolvedSymbol: symbol.toUpperCase(),
      provider: "Stooq Daily CSV",
      currency: "USD",
      lookbackDays: days,
      priceBasis: "adjusted_total_return",
      bars: bars.slice(-days),
    });
  }
}
