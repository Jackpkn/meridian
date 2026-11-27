import type { AssetCategory, EconomicLink } from "../domain/cross-asset";

const CRYPTO_SET = new Set([
  "BTC", "BTC-USD", "BTCUSDT", "BITCOIN",
  "ETH", "ETH-USD", "ETHUSDT", "ETHEREUM",
  "SOL", "SOL-USD", "SOLUSDT", "IBIT", "FBTC", "ETHA",
]);

const COMMODITY_SET = new Set([
  "GOLD", "XAU", "XAUUSD", "XAU/USD", "GC=F", "GLD", "IAU", "SGOL",
  "SILVER", "SLV", "SI=F", "OIL", "WTI", "BRENT", "CL=F", "BZ=F",
  "COPPER", "HG=F", "NATGAS", "NG=F",
]);

const FOREX_SET = new Set([
  "EURUSD", "EUR/USD", "EURUSD=X",
  "USDJPY", "USD/JPY", "JPY=X",
  "GBPUSD", "GBP/USD", "GBPUSD=X",
  "USDINR", "USD/INR", "INR=X",
  "USDCNY", "USD/CNY", "CNY=X",
  "AUDUSD", "AUD/USD", "AUDUSD=X",
  "USDCHF", "USD/CHF", "CHF=X",
  "DXY", "DX-Y.NYB",
]);

const BOND_SET = new Set(["TLT", "IEF", "SHY", "SGOV", "HYG", "LQD", "^TNX", "US10Y", "BND", "TIP"]);

const EQUITY_PEERS: Record<string, EconomicLink[]> = {
  NVDA: [
    { symbol: "SMH", label: "VanEck Semiconductor ETF", category: "equity", relationType: "direct", expectedSign: "positive", mechanism: "Sector-wide semiconductor valuation & AI cycle beta" },
    { symbol: "TSM", label: "TSMC (Foundry Supplier)", category: "equity", relationType: "direct", expectedSign: "positive", mechanism: "Primary wafer/CoWoS foundry bottleneck & supply chain" },
    { symbol: "AMD", label: "AMD (GPU Peer)", category: "equity", relationType: "direct", expectedSign: "positive", mechanism: "Direct AI accelerator competitive read-through" },
    { symbol: "MSFT", label: "Microsoft (Hyperscaler CapEx)", category: "equity", relationType: "indirect_second_order", expectedSign: "positive", mechanism: "Top cloud AI CapEx customer demand signal" },
  ],
  AAPL: [
    { symbol: "QQQ", label: "Nasdaq-100 Index", category: "equity", relationType: "direct", expectedSign: "positive", mechanism: "Mega-cap tech index beta & passive flow driver" },
    { symbol: "TSM", label: "TSMC (Silicon Supplier)", category: "equity", relationType: "indirect_second_order", expectedSign: "positive", mechanism: "Primary SoC supply chain exposure" },
    { symbol: "USDCNY", label: "USD/CNY FX", category: "forex", relationType: "indirect_second_order", expectedSign: "negative", mechanism: "Greater China revenue & manufacturing FX/tariff sensitivity" },
  ],
  TSLA: [
    { symbol: "QQQ", label: "Nasdaq-100 Index", category: "equity", relationType: "direct", expectedSign: "positive", mechanism: "Long-duration growth equity beta" },
    { symbol: "CL=F", label: "WTI Crude Oil", category: "gold_commodity", relationType: "indirect_second_order", expectedSign: "regime_dependent", mechanism: "EV adoption incentive vs consumer inflation squeeze" },
  ],
};

/**
 * Layer 1 Economic Mechanism Graph (Pure Domain, Zero I/O):
 * Classifies any asset (Gold, Crypto, Forex, Equities, Bonds) and returns its
 * direct first-order AND indirect second-order cross-asset transmission candidates.
 */
export class EconomicGraphService {
  classifyAsset(symbol: string): AssetCategory {
    const clean = symbol.trim().toUpperCase();
    if (CRYPTO_SET.has(clean)) return "crypto";
    if (COMMODITY_SET.has(clean)) return "gold_commodity";
    if (FOREX_SET.has(clean) || clean.endsWith("=X") || /^[A-Z]{3}\/[A-Z]{3}$/.test(clean)) {
      return "forex";
    }
    if (BOND_SET.has(clean)) return "bond_rates";
    if (clean === "VIX" || clean === "^VIX") return "macro_index";
    return "equity";
  }

  getRecommendedFredSeries(symbol: string): string[] {
    const clean = symbol.trim().toUpperCase();
    const cat = this.classifyAsset(clean);

    if (cat === "forex") {
      const base = ["DTWEXBGS", "DGS2", "DGS10", "VIXCLS"];
      if (clean.includes("JPY")) return [...base, "DEXJPUS", "IRLTLT01JPM156N"];
      if (clean.includes("EUR")) return [...base, "DEXUSEU", "IRLTLT01EZM156N"];
      if (clean.includes("INR")) return [...base, "DEXINUS", "DCOILWTICO"];
      if (clean.includes("GBP")) return [...base, "DEXUSUK"];
      return base;
    }
    if (cat === "crypto") {
      return ["DFII10", "DTWEXBGS", "BAMLH0A0HYM2", "VIXCLS"];
    }
    if (cat === "equity") {
      return ["DGS10", "DFII10", "BAMLH0A0HYM2", "VIXCLS"];
    }
    if (cat === "bond_rates") {
      return ["DGS2", "DGS10", "DFII10", "T10YIE", "BAMLH0A0HYM2"];
    }
    // Gold & commodities
    return ["DFII10", "DTWEXBGS", "DGS2", "T10YIE", "BAMLH0A0HYM2"];
  }

  getTransmissionCandidates(symbol: string): EconomicLink[] {
    const clean = symbol.trim().toUpperCase();
    const cat = this.classifyAsset(clean);

    const universalMacro: EconomicLink[] = [
      { symbol: "DXY", label: "US Dollar Index (DXY)", category: "forex", relationType: cat === "gold_commodity" || cat === "forex" ? "direct" : "indirect_second_order", expectedSign: "negative", mechanism: "Global dollar liquidity & USD-denominated pricing pressure" },
      { symbol: "^TNX", label: "US 10Y Treasury Yield", category: "bond_rates", relationType: cat === "bond_rates" || cat === "gold_commodity" ? "direct" : "indirect_second_order", expectedSign: "negative", mechanism: "Risk-free discount rate & opportunity cost of non-yielding assets" },
      { symbol: "USDJPY", label: "USD/JPY Carry Proxy", category: "forex", relationType: "indirect_second_order", expectedSign: "positive", mechanism: "Yen carry-trade unwind triggers cross-asset deleveraging across tech, crypto & gold" },
      { symbol: "^VIX", label: "CBOE Volatility Index (VIX)", category: "macro_index", relationType: "indirect_second_order", expectedSign: "negative", mechanism: "Systemic risk-off vol spike & cross-asset margin calls" },
      { symbol: "HYG", label: "US High-Yield Credit ETF", category: "bond_rates", relationType: "indirect_second_order", expectedSign: "positive", mechanism: "Credit-spread tightening/widening leading risk-asset liquidity" },
      { symbol: "CL=F", label: "WTI Crude Oil Futures", category: "gold_commodity", relationType: "indirect_second_order", expectedSign: "regime_dependent", mechanism: "Energy shock feeds inflation expectations, central-bank path & EM FX balances" },
      { symbol: "QQQ", label: "Nasdaq-100 (Growth Risk)", category: "equity", relationType: cat === "equity" || cat === "crypto" ? "direct" : "indirect_second_order", expectedSign: "positive", mechanism: "Global growth-liquidity & institutional risk appetite bellwether" },
      { symbol: "GLD", label: "SPDR Gold Trust", category: "gold_commodity", relationType: "indirect_second_order", expectedSign: "regime_dependent", mechanism: "Safe-haven vs margin-liquidation collateral demand" },
      { symbol: "BTC", label: "Bitcoin Spot", category: "crypto", relationType: "indirect_second_order", expectedSign: "positive", mechanism: "High-beta 24/7 global liquidity & speculative leverage indicator" },
    ];

    const specific: EconomicLink[] = [];
    if (cat === "equity" && EQUITY_PEERS[clean]) {
      specific.push(...EQUITY_PEERS[clean]);
    } else if (cat === "equity") {
      specific.push({
        symbol: "SPY",
        label: "S&P 500 Market Index",
        category: "equity",
        relationType: "direct",
        expectedSign: "positive",
        mechanism: "Broad US equity market systematic beta",
      });
    } else if (cat === "forex") {
      specific.push(
        { symbol: "EURUSD", label: "EUR/USD", category: "forex", relationType: "direct", expectedSign: "regime_dependent", mechanism: "Primary G10 dollar cross-rate co-movement" },
        { symbol: "TLT", label: "US 20Y+ Treasury Bond ETF", category: "bond_rates", relationType: "direct", expectedSign: "regime_dependent", mechanism: "Long-end US yield differential driver" }
      );
    } else if (cat === "crypto") {
      specific.push(
        { symbol: "ETH", label: "Ethereum Spot", category: "crypto", relationType: "direct", expectedSign: "positive", mechanism: "Broad digital-asset ecosystem beta" },
        { symbol: "IBIT", label: "iShares Bitcoin Trust ETF", category: "crypto", relationType: "direct", expectedSign: "positive", mechanism: "Institutional spot ETF creation/redemption flow proxy" }
      );
    } else if (cat === "gold_commodity") {
      specific.push(
        { symbol: "SLV", label: "iShares Silver Trust", category: "gold_commodity", relationType: "direct", expectedSign: "positive", mechanism: "Precious-metals complex co-movement & industrial demand check" },
        { symbol: "TIP", label: "US TIPS Inflation-Protected Bonds", category: "bond_rates", relationType: "direct", expectedSign: "positive", mechanism: "Real-yield inverse proxy (falling TIPS price = rising real yields = headwind for gold)" }
      );
    }

    // Deduplicate and exclude self
    const seen = new Set<string>([clean]);
    const merged: EconomicLink[] = [];
    for (const item of [...specific, ...universalMacro]) {
      const key = item.symbol.toUpperCase();
      if (seen.has(key)) continue;
      if ((clean === "GOLD" || clean === "GC=F" || clean === "IAU") && key === "GLD") continue;
      if ((clean === "BTC-USD" || clean === "BITCOIN") && key === "BTC") continue;
      if ((clean === "JPY=X" || clean === "USD/JPY") && key === "USDJPY") continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }
}
