import type {
  BrokerSyncPayload,
  SyncedPosition,
} from "@/core/services/broker-import.service";

interface AlpacaAccountResponse {
  cash?: string;
  portfolio_value?: string;
  equity?: string;
  currency?: string;
}

interface AlpacaPositionResponse {
  symbol: string;
  qty: string;
  market_value: string;
  cost_basis: string;
  asset_class?: string;
}

/**
 * Strictly READ-ONLY Alpaca Markets API v2 Adapter (Paper & Live):
 * Only calls `GET /v2/account` and `GET /v2/positions` — never submits orders.
 * Credentials are read from environment (`ALPACA_API_KEY` / `ALPACA_API_SECRET`) or
 * one-time request headers/body and are NEVER persisted to disk.
 */
export class AlpacaBrokerAdapter {
  async fetchReadOnlyPositions(params?: {
    apiKey?: string;
    apiSecret?: string;
    paper?: boolean;
  }): Promise<BrokerSyncPayload> {
    const apiKey = params?.apiKey?.trim() || process.env.ALPACA_API_KEY?.trim();
    const apiSecret = params?.apiSecret?.trim() || process.env.ALPACA_API_SECRET?.trim();
    const isPaper =
      params?.paper !== undefined
        ? params.paper
        : process.env.ALPACA_PAPER !== "false";

    if (!apiKey || !apiSecret) {
      throw new Error(
        "ALPACA_CREDENTIALS_MISSING: Set ALPACA_API_KEY and ALPACA_API_SECRET in .env or provide one-time read-only keys."
      );
    }

    const baseUrl = isPaper
      ? "https://paper-api.alpaca.markets"
      : "https://api.alpaca.markets";
    const headers = {
      "APCA-API-KEY-ID": apiKey,
      "APCA-API-SECRET-KEY": apiSecret,
      Accept: "application/json",
    };

    const [acctRes, posRes] = await Promise.all([
      fetch(`${baseUrl}/v2/account`, {
        headers,
        signal: AbortSignal.timeout(6000),
      }),
      fetch(`${baseUrl}/v2/positions`, {
        headers,
        signal: AbortSignal.timeout(6000),
      }),
    ]);

    if (!acctRes.ok) {
      throw new Error(`Alpaca account fetch failed (HTTP ${acctRes.status}). Check API key & paper/live toggle.`);
    }
    if (!posRes.ok) {
      throw new Error(`Alpaca positions fetch failed (HTTP ${posRes.status}).`);
    }

    const acct = (await acctRes.json()) as AlpacaAccountResponse;
    const rawPositions = (await posRes.json()) as AlpacaPositionResponse[];
    const liquidCash = Number(Math.max(0, Number(acct.cash ?? 0) || 0).toFixed(2));

    const positions: SyncedPosition[] = rawPositions
      .map((p) => {
        const cleanSym = p.symbol.toUpperCase().replace(/\/USD$/, "").replace(/USD$/, (m, offset, full) =>
          p.asset_class === "crypto" && full.length > 3 ? "" : m
        );
        const mv = Math.max(0, Number(p.market_value) || 0);
        const qty = Math.max(0, Number(p.qty) || 0);
        const basis = Math.max(0, Number(p.cost_basis) || 0);
        const assetClass =
          p.asset_class === "crypto" ? "Digital Assets" : "Single Stock";
        return {
          symbol: cleanSym,
          name: cleanSym,
          assetClass,
          marketValue: Number(mv.toFixed(2)),
          shares: qty > 0 ? Number(qty.toFixed(6)) : undefined,
          costBasisUsd: basis > 0 ? Number(basis.toFixed(2)) : undefined,
        };
      })
      .filter((p) => p.marketValue > 0);

    return {
      providerLabel: isPaper ? "Alpaca Paper (Read-Only)" : "Alpaca Live (Read-Only)",
      positions,
      liquidCash,
      warnings: [],
    };
  }
}
