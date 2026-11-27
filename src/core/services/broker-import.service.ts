import type { Holding, InvestorProfile } from "../domain/investor";
import { recalculatePortfolioWeights } from "./paper-execution.service";

export interface SyncedPosition {
  symbol: string;
  name: string;
  assetClass: string;
  marketValue: number;
  shares?: number;
  costBasisUsd?: number;
  acquiredAt?: string;
}

export interface BrokerSyncPayload {
  providerLabel: string;
  positions: SyncedPosition[];
  liquidCash: number;
  warnings: string[];
}

export interface BrokerSyncDiff {
  providerLabel: string;
  addedSymbols: string[];
  updatedSymbols: string[];
  removedSymbols: string[];
  previousTotalUsd: number;
  nextTotalUsd: number;
  totalDeltaUsd: number;
  previousCashUsd: number;
  nextCashUsd: number;
  cashDeltaUsd: number;
  positionsCount: number;
  warnings: string[];
}

const CASH_SWEEP_SYMBOLS = new Set([
  "CASH",
  "USD",
  "SPAXX",
  "FDRXX",
  "FCASH",
  "VMFXX",
  "SWVXX",
  "SNAXX",
  "CORE",
]);

function inferAssetClass(symbol: string, rawClass?: string): string {
  const clean = rawClass?.trim();
  if (clean && !/us_equity|equity/i.test(clean)) return clean;
  const sym = symbol.toUpperCase();
  if (CASH_SWEEP_SYMBOLS.has(sym)) return "Cash";
  if (["BTC", "ETH", "SOL", "BTCUSD", "ETHUSD", "SOLUSD"].includes(sym)) {
    return "Digital Assets";
  }
  if (["GLD", "IAU", "SLV", "GDX", "SGOL"].includes(sym)) return "Commodities";
  if (["SGOV", "SHV", "BIL", "VTEB", "AGG", "BND", "TLT", "MUB"].includes(sym)) {
    return "Fixed Income";
  }
  if (["SCHP", "TIP", "VTIP"].includes(sym)) return "Inflation-Linked";
  if (
    ["SPY", "VOO", "VTI", "QQQ", "QQQM", "SCHD", "IVV", "SMH", "SOXX", "XLK", "VEA", "VWO"].includes(
      sym
    )
  ) {
    return "US Equity";
  }
  return "Single Stock";
}

function parseMoney(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[$,\s%]/g, "").replace(/^\((.+)\)$/, "-$1");
  if (!cleaned || cleaned === "--" || cleaned === "n/a") return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * RFC-4180-compatible single CSV line splitter supporting quoted fields with commas.
 */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeSymbol(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\*\*$/, "")
    .replace(/\/USD$/, "")
    .replace(/^USD$/, "CASH");
}

/**
 * Pure Domain Multi-Broker Import & Reconciliation Engine (zero I/O):
 * Parses exported CSV holdings from Fidelity, Charles Schwab, Interactive Brokers,
 * Vanguard, Robinhood, or Meridian format and reconciles them cleanly against an
 * investor's portfolio while preserving lot metadata and guardrails.
 */
export class BrokerImportService {
  parseBrokerCsv(rawCsv: string): BrokerSyncPayload {
    const lines = rawCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      return {
        providerLabel: "Broker CSV",
        positions: [],
        liquidCash: 0,
        warnings: ["CSV input is empty."],
      };
    }

    // Locate the header line (brokers often prepend 1-3 summary title rows before headers)
    let headerIdx = -1;
    let headers: string[] = [];
    for (let i = 0; i < Math.min(8, lines.length); i++) {
      const cols = splitCsvLine(lines[i]).map((c) => c.toLowerCase());
      if (
        cols.some((c) => /^(symbol|ticker|investment|security)$/.test(c)) &&
        cols.some((c) => /value|quantity|shares|position|balance/.test(c))
      ) {
        headerIdx = i;
        headers = cols;
        break;
      }
    }

    const findCol = (patterns: RegExp[]): number => {
      for (const p of patterns) {
        const idx = headers.findIndex((h) => p.test(h));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const symCol = headerIdx >= 0 ? findCol([/^symbol$/, /^ticker$/, /symbol|ticker/]) : 0;
    const nameCol =
      headerIdx >= 0
        ? findCol([/description|security name|investment name|asset name|^name$/])
        : -1;
    const classCol =
      headerIdx >= 0 ? findCol([/asset\s*class|security\s*type|^type$|category/]) : -1;
    const qtyCol =
      headerIdx >= 0 ? findCol([/^quantity$|^shares$|^position$|qty/]) : -1;
    const priceCol =
      headerIdx >= 0 ? findCol([/last\s*price|mark\s*price|share\s*price|^price$/]) : -1;
    const valCol =
      headerIdx >= 0
        ? findCol([
            /current\s*value/,
            /market\s*value/,
            /total\s*value/,
            /value\s*usd|^value$/,
            /position\s*value/,
          ])
        : 1;
    const basisCol =
      headerIdx >= 0
        ? findCol([/cost\s*basis\s*total/, /cost\s*basis/, /costbasismoney/, /basis/])
        : -1;
    const avgCostCol =
      headerIdx >= 0 ? findCol([/average\s*cost|avg\s*cost|cost\s*per\s*share/]) : -1;
    const acqCol =
      headerIdx >= 0 ? findCol([/acquired|purchase\s*date|open\s*date/]) : -1;

    const providerLabel =
      headers.some((h) => h.includes("current value")) &&
      headers.some((h) => h.includes("cost basis total"))
        ? "Fidelity CSV"
        : headers.some((h) => h.includes("costbasismoney") || h.includes("markprice"))
          ? "Interactive Brokers CSV"
          : headers.some((h) => h.includes("market value")) &&
              headers.some((h) => h.includes("quantity"))
            ? "Schwab / Brokerage CSV"
            : "Broker CSV";

    const bySymbol = new Map<string, SyncedPosition>();
    let liquidCash = 0;
    const warnings: string[] = [];

    const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
    for (let i = startRow; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const rawSym = cols[symCol] ?? "";
      if (!rawSym || /total|account\s*total|pending\s*activity/i.test(rawSym)) {
        continue;
      }

      // Handle Schwab/Fidelity "Cash & Cash Investments" rows
      const isCashRow =
        /cash\s*&|cash\s*balance|money\s*market|core\s*account/i.test(rawSym) ||
        CASH_SWEEP_SYMBOLS.has(normalizeSymbol(rawSym));

      const qty = qtyCol >= 0 ? parseMoney(cols[qtyCol]) : undefined;
      const price = priceCol >= 0 ? parseMoney(cols[priceCol]) : undefined;
      let val = valCol >= 0 ? parseMoney(cols[valCol]) : undefined;
      if (val === undefined && qty !== undefined && price !== undefined) {
        val = Number((qty * price).toFixed(2));
      }
      if (val === undefined || val < 0) {
        if (cols.length >= 2) {
          warnings.push(`Skipped row "${rawSym}" (missing numeric market value).`);
        }
        continue;
      }

      if (isCashRow) {
        liquidCash = Number((liquidCash + val).toFixed(2));
        continue;
      }

      const symbol = normalizeSymbol(rawSym);
      if (!/^[A-Z0-9.-]{1,12}$/.test(symbol)) continue;

      let costBasisUsd = basisCol >= 0 ? parseMoney(cols[basisCol]) : undefined;
      if (costBasisUsd === undefined && avgCostCol >= 0 && qty !== undefined) {
        const avg = parseMoney(cols[avgCostCol]);
        if (avg !== undefined) costBasisUsd = Number((avg * qty).toFixed(2));
      }

      const name = (nameCol >= 0 ? cols[nameCol] : "")?.trim() || symbol;
      const assetClass = inferAssetClass(symbol, classCol >= 0 ? cols[classCol] : undefined);
      const acquiredAt = acqCol >= 0 ? cols[acqCol]?.trim() || undefined : undefined;

      const prev = bySymbol.get(symbol);
      if (prev) {
        prev.marketValue = Number((prev.marketValue + val).toFixed(2));
        if (qty !== undefined) {
          prev.shares = Number(((prev.shares ?? 0) + qty).toFixed(6));
        }
        if (costBasisUsd !== undefined) {
          prev.costBasisUsd = Number(((prev.costBasisUsd ?? 0) + costBasisUsd).toFixed(2));
        }
      } else {
        bySymbol.set(symbol, {
          symbol,
          name,
          assetClass,
          marketValue: Number(val.toFixed(2)),
          ...(qty !== undefined && qty > 0 ? { shares: Number(qty.toFixed(6)) } : {}),
          ...(costBasisUsd !== undefined && costBasisUsd >= 0
            ? { costBasisUsd: Number(costBasisUsd.toFixed(2)) }
            : {}),
          ...(acquiredAt ? { acquiredAt } : {}),
        });
      }
    }

    return {
      providerLabel,
      positions: Array.from(bySymbol.values()).sort((a, b) => b.marketValue - a.marketValue),
      liquidCash,
      warnings,
    };
  }

  mergeSyncedHoldings(
    profile: InvestorProfile,
    synced: BrokerSyncPayload,
    options?: { preserveExistingCashIfZero?: boolean }
  ): { updatedProfile: InvestorProfile; diff: BrokerSyncDiff } {
    const prevBySym = new Map<string, Holding>(
      profile.portfolio.holdings.map((h) => [h.symbol.toUpperCase(), h])
    );
    const nextHoldings: Holding[] = [];
    const addedSymbols: string[] = [];
    const updatedSymbols: string[] = [];

    const syncSource = /alpaca/i.test(synced.providerLabel) ? "alpaca_api" : "broker_csv";
    const syncedAt = new Date().toISOString();

    for (const pos of synced.positions) {
      const sym = pos.symbol.toUpperCase();
      if (sym === "CASH") continue;
      const prev = prevBySym.get(sym);
      if (prev) updatedSymbols.push(sym);
      else addedSymbols.push(sym);

      nextHoldings.push({
        symbol: sym,
        name: pos.name || prev?.name || sym,
        assetClass: pos.assetClass || prev?.assetClass || inferAssetClass(sym),
        marketValue: Number(pos.marketValue.toFixed(2)),
        weightPct: 0,
        ...(pos.shares !== undefined
          ? { shares: pos.shares }
          : prev?.shares !== undefined
            ? { shares: prev.shares }
            : {}),
        ...(pos.costBasisUsd !== undefined
          ? { costBasisUsd: pos.costBasisUsd }
          : prev?.costBasisUsd !== undefined
            ? { costBasisUsd: prev.costBasisUsd }
            : {}),
        ...(pos.acquiredAt
          ? { acquiredAt: pos.acquiredAt }
          : prev?.acquiredAt
            ? { acquiredAt: prev.acquiredAt }
            : {}),
        ...(prev?.expenseRatioBps !== undefined
          ? { expenseRatioBps: prev.expenseRatioBps }
          : {}),
        provenance: {
          source: syncSource,
          confirmedAt: syncedAt,
          note: synced.providerLabel,
        },
      });
    }

    const nextSymbols = new Set(nextHoldings.map((h) => h.symbol));
    const removedSymbols = profile.portfolio.holdings
      .map((h) => h.symbol.toUpperCase())
      .filter((s) => s !== "CASH" && !nextSymbols.has(s));

    const nextCash =
      synced.liquidCash === 0 && options?.preserveExistingCashIfZero
        ? profile.portfolio.liquidCash
        : Number(Math.max(0, synced.liquidCash).toFixed(2));

    nextHoldings.push({
      symbol: "CASH",
      name: prevBySym.get("CASH")?.name || "Broker Cash Reserve",
      assetClass: "Cash",
      marketValue: nextCash,
      weightPct: 0,
    });

    const updatedProfile = recalculatePortfolioWeights({
      ...profile,
      dataProvenance: {
        source: syncSource,
        confirmedAt: syncedAt,
        note: `Synced via ${synced.providerLabel}`,
      },
      portfolio: {
        totalValue: 0,
        liquidCash: nextCash,
        holdings: nextHoldings,
      },
    });

    return {
      updatedProfile,
      diff: {
        providerLabel: synced.providerLabel,
        addedSymbols,
        updatedSymbols,
        removedSymbols,
        previousTotalUsd: profile.portfolio.totalValue,
        nextTotalUsd: updatedProfile.portfolio.totalValue,
        totalDeltaUsd: Number(
          (updatedProfile.portfolio.totalValue - profile.portfolio.totalValue).toFixed(2)
        ),
        previousCashUsd: profile.portfolio.liquidCash,
        nextCashUsd: updatedProfile.portfolio.liquidCash,
        cashDeltaUsd: Number(
          (updatedProfile.portfolio.liquidCash - profile.portfolio.liquidCash).toFixed(2)
        ),
        positionsCount: synced.positions.length,
        warnings: synced.warnings,
      },
    };
  }
}
