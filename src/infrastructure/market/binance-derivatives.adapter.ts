import { mean } from "simple-statistics";
import type { CryptoDerivativesSnapshot } from "@/core/domain/cross-asset";
import type { CryptoDerivativesPort } from "@/core/ports/cross-asset";

const PERP_PAIRS: Record<string, string> = {
  BTC: "BTCUSDT",
  "BTC-USD": "BTCUSDT",
  BITCOIN: "BTCUSDT",
  IBIT: "BTCUSDT",
  ETH: "ETHUSDT",
  "ETH-USD": "ETHUSDT",
  ETHEREUM: "ETHUSDT",
  SOL: "SOLUSDT",
  "SOL-USD": "SOLUSDT",
  XRP: "XRPUSDT",
  BNB: "BNBUSDT",
};

/**
 * Live zero-key CryptoDerivativesPort backed by Binance Futures public API:
 * pulls perpetual funding rates, open interest collapse/expansion, and global long/short ratio
 * to detect leverage washouts, long liquidation cascades, and short squeezes.
 */
export class BinanceDerivativesAdapter implements CryptoDerivativesPort {
  readonly providerName = "Binance Futures Public Derivatives API";

  async fetchDerivatives(params: {
    symbol: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<CryptoDerivativesSnapshot> {
    const clean = params.symbol.trim().toUpperCase();
    const pair = PERP_PAIRS[clean] ?? (clean.endsWith("USDT") ? clean : `${clean}USDT`);
    const days = Math.min(30, Math.max(3, Math.round(params.lookbackDays)));
    const fundingLimit = Math.min(90, days * 3); // 3 funding intervals per day (8h each)

    const [fundingRes, oiHistRes, lsRes] = await Promise.all([
      fetch(
        `https://fapi.binance.com/fapi/v1/fundingRate?symbol=${encodeURIComponent(pair)}&limit=${fundingLimit}`,
        { signal: params.signal, cache: "no-store" }
      ),
      fetch(
        `https://fapi.binance.com/futures/data/openInterestHist?symbol=${encodeURIComponent(pair)}&period=1d&limit=${days}`,
        { signal: params.signal, cache: "no-store" }
      ),
      fetch(
        `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(pair)}&period=1d&limit=${days}`,
        { signal: params.signal, cache: "no-store" }
      ).catch(() => null),
    ]);

    if (!fundingRes.ok) {
      throw new Error(`Binance Futures funding HTTP ${fundingRes.status} for ${pair}`);
    }
    if (!oiHistRes.ok) {
      throw new Error(`Binance Futures OI HTTP ${oiHistRes.status} for ${pair}`);
    }

    const fundingRows = (await fundingRes.json()) as Array<{
      fundingRate: string;
      fundingTime: number;
    }>;
    const oiRows = (await oiHistRes.json()) as Array<{
      sumOpenInterest: string;
      sumOpenInterestValue: string;
      timestamp: number;
    }>;
    const lsRows =
      lsRes && lsRes.ok
        ? ((await lsRes.json()) as Array<{ longShortRatio: string }>)
        : [];

    const ratesPct = fundingRows
      .map((r) => Number(r.fundingRate) * 100)
      .filter((v) => Number.isFinite(v));
    const latestFundingPct = ratesPct[ratesPct.length - 1] ?? 0;
    const recent7d = ratesPct.slice(-21);
    const avg7dPct = recent7d.length > 0 ? mean(recent7d) : latestFundingPct;
    const annualizedFundingPct = Number((avg7dPct * 3 * 365).toFixed(2));

    const firstOi = oiRows[0];
    const lastOi = oiRows[oiRows.length - 1];
    const startOiUsd = Number(firstOi?.sumOpenInterestValue ?? 0);
    const endOiUsd = Number(lastOi?.sumOpenInterestValue ?? 0);
    const endOiContracts = Number(lastOi?.sumOpenInterest ?? 0);
    const oiChangePct =
      startOiUsd > 0
        ? Number((((endOiUsd - startOiUsd) / startOiUsd) * 100).toFixed(2))
        : 0;

    const latestLsRaw = lsRows[lsRows.length - 1]?.longShortRatio;
    const longShortRatio =
      latestLsRaw && Number.isFinite(Number(latestLsRaw))
        ? Number(Number(latestLsRaw).toFixed(2))
        : null;

    let positioningSignal: CryptoDerivativesSnapshot["positioningSignal"] = "neutral";
    let summary = "Balanced perpetual futures funding and stable open interest.";

    if (oiChangePct <= -10 && latestFundingPct <= 0.005) {
      positioningSignal = "long_liquidation_cascade";
      summary = `Open interest contracted ${oiChangePct}% while funding compressed to ${latestFundingPct.toFixed(4)}% — classic leverage washout / long liquidation cascade.`;
    } else if (oiChangePct <= -8 && latestFundingPct < 0) {
      positioningSignal = "short_squeeze";
      summary = `Negative funding (${latestFundingPct.toFixed(4)}%) with sharp OI drop (${oiChangePct}%) signals forced short covering / squeeze.`;
    } else if (annualizedFundingPct >= 20) {
      positioningSignal = "crowded_longs";
      summary = `Elevated annualized funding (${annualizedFundingPct}%) indicates crowded leveraged longs vulnerable to downside liquidation.`;
    } else if (annualizedFundingPct <= -5) {
      positioningSignal = "crowded_shorts";
      summary = `Negative annualized funding (${annualizedFundingPct}%) indicates crowded short positioning vulnerable to upside squeeze.`;
    }

    return {
      symbol: clean,
      pair,
      provider: this.providerName,
      asOf: new Date().toISOString(),
      latestFundingRatePct: Number(latestFundingPct.toFixed(4)),
      avgFundingRate7dPct: Number(avg7dPct.toFixed(4)),
      annualizedFundingPct,
      openInterestContracts: Math.round(endOiContracts),
      openInterestUsd: Math.round(endOiUsd),
      openInterestChangeWindowPct: oiChangePct,
      longShortAccountRatio: longShortRatio,
      positioningSignal,
      summary,
    };
  }
}
