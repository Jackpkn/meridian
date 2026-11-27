import type { ScopedTool } from "@/core/ports/agent";
import type { CryptoDerivativesPort } from "@/core/ports/cross-asset";

/**
 * Crypto-native derivatives positioning tool (Binance Futures public API — zero key):
 * exposes perpetual funding rates, open interest collapse/expansion, and long/short ratio
 * to isolate liquidation cascades and short squeezes.
 */
export function createCryptoDerivativesTool(
  derivativesPort: CryptoDerivativesPort
): ScopedTool {
  return {
    name: "fetch_crypto_derivatives",
    category: "market_data",
    description:
      "Fetch live perpetual futures funding rates, open interest change, and global long/short ratio for crypto assets (BTC, ETH, SOL, etc.) to detect leverage washouts, long liquidation cascades, or short squeezes.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Crypto symbol (e.g. BTC, ETH, SOL, IBIT).",
        },
        lookback_days: {
          type: "number",
          description: "Lookback window in days (default 14, max 30).",
        },
      },
      required: ["symbol"],
    },
    async execute(args) {
      const symbol = String(args.symbol || "BTC").trim();
      const lookbackDays = Number(args.lookback_days) || 14;
      return derivativesPort.fetchDerivatives({ symbol, lookbackDays });
    },
  };
}
