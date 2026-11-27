import type { EtfConstituentWeight } from "@/core/services/lookthrough-exposure.service";

interface CachedEtfEntry {
  fetchedAt: number;
  constituents: EtfConstituentWeight[];
}

interface YahooSession {
  cookie: string;
  crumb: string;
  fetchedAt: number;
}

const CACHE_TTL_MS = 6 * 3600 * 1000;
const SESSION_TTL_MS = 25 * 60 * 1000;
const etfHoldingsCache = new Map<string, CachedEtfEntry>();
let cachedYahooSession: YahooSession | null = null;

async function getYahooSession(): Promise<YahooSession | null> {
  if (cachedYahooSession && Date.now() - cachedYahooSession.fetchedAt < SESSION_TTL_MS) {
    return cachedYahooSession;
  }

  try {
    // Step 1: Obtain Yahoo consent/session cookie
    const cookieRes = await fetch("https://fc.yahoo.com", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });

    const rawCookies =
      typeof cookieRes.headers.getSetCookie === "function"
        ? cookieRes.headers.getSetCookie()
        : cookieRes.headers.get("set-cookie")
          ? [cookieRes.headers.get("set-cookie")!]
          : [];
    const cookieHeader = rawCookies
      .map((c) => c.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
    if (!cookieHeader) return null;

    // Step 2: Obtain matching Yahoo Finance crumb token
    const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
        Cookie: cookieHeader,
        Accept: "text/plain",
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    if (!crumb || crumb.startsWith("{") || crumb.includes("<")) return null;

    cachedYahooSession = { cookie: cookieHeader, crumb, fetchedAt: Date.now() };
    return cachedYahooSession;
  } catch {
    return null;
  }
}

function inferConstituentSector(symbol: string, etfSymbol: string): string {
  const s = symbol.toUpperCase();
  if (["NVDA", "AVGO", "AMD", "TSM", "ASML", "INTC", "QCOM", "TXN", "MU", "AMAT", "LRCX"].includes(s)) {
    return "Semiconductors & AI";
  }
  if (["AAPL", "MSFT", "AMZN", "META", "GOOGL", "GOOG", "NFLX", "ORCL", "CRM", "ADBE"].includes(s)) {
    return "Technology & AI";
  }
  if (["JPM", "BAC", "V", "MA", "BRK-B", "BRK.B", "GS", "MS"].includes(s)) {
    return "Financials";
  }
  if (["LLY", "UNH", "JNJ", "ABBV", "MRK", "PFE"].includes(s)) {
    return "Healthcare";
  }
  if (["XOM", "CVX", "COP"].includes(s)) {
    return "Energy";
  }
  if (["SMH", "SOXX"].includes(etfSymbol.toUpperCase())) {
    return "Semiconductors & AI";
  }
  return "Broad US Equity";
}

/**
 * Live Dynamic ETF Top-Holdings Adapter:
 * Fetches real top-10 ETF constituents via Yahoo Finance quoteSummary (`topHoldings`),
 * caches for 6 hours, and gracefully returns null if unavailable so `LookThroughExposureService`
 * seamlessly falls back to its built-in SEC Form N-PORT reference catalog.
 */
export class LiveEtfHoldingsAdapter {
  async fetchTopHoldings(symbol: string): Promise<EtfConstituentWeight[] | null> {
    const sym = symbol.trim().toUpperCase();
    if (!sym || sym === "CASH") return null;

    const cached = etfHoldingsCache.get(sym);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.constituents;
    }

    const session = await getYahooSession();
    const crumbParam = session ? `&crumb=${encodeURIComponent(session.crumb)}` : "";
    const endpoints = [
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=topHoldings${crumbParam}`,
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=topHoldings${crumbParam}`,
    ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            Accept: "application/json",
            ...(session ? { Cookie: session.cookie } : {}),
          },
          signal: AbortSignal.timeout(4500),
        });
        if (res.status === 401 || res.status === 403) {
          cachedYahooSession = null;
          continue;
        }
        if (!res.ok) continue;

        const data = (await res.json()) as {
          quoteSummary?: {
            result?: Array<{
              topHoldings?: {
                holdings?: Array<{
                  symbol?: string;
                  holdingName?: string;
                  holdingPercent?: { raw?: number };
                }>;
              };
            }>;
          };
        };

        const rawHoldings = data.quoteSummary?.result?.[0]?.topHoldings?.holdings ?? [];
        if (rawHoldings.length === 0) continue;

        const constituents: EtfConstituentWeight[] = [];
        let topSum = 0;
        for (const h of rawHoldings) {
          const hSym = (h.symbol || "").trim().toUpperCase();
          const rawPct = h.holdingPercent?.raw;
          if (!hSym || typeof rawPct !== "number" || !Number.isFinite(rawPct) || rawPct <= 0) {
            continue;
          }
          const weightPct = Number((rawPct * 100).toFixed(2));
          topSum += weightPct;
          constituents.push({
            symbol: hSym,
            name: (h.holdingName || hSym).trim(),
            sector: inferConstituentSector(hSym, sym),
            weightPct,
          });
        }

        if (constituents.length === 0) continue;

        const remainder = Number(Math.max(0, 100 - topSum).toFixed(2));
        if (remainder > 0.1) {
          constituents.push({
            symbol: `${sym}_OTHER`,
            name: `${sym} Remaining Constituents`,
            sector: inferConstituentSector("", sym),
            weightPct: remainder,
          });
        }

        etfHoldingsCache.set(sym, { fetchedAt: Date.now(), constituents });
        return constituents;
      } catch {
        // Try fallback mirror or gracefully degrade to N-PORT catalog
      }
    }

    return null;
  }

  async fetchForHoldings(
    symbols: string[]
  ): Promise<{ map: Record<string, EtfConstituentWeight[]>; liveResolvedSymbols: string[] }> {
    const unique = Array.from(
      new Set(
        symbols
          .map((s) => s.trim().toUpperCase())
          .filter((s) => s && s !== "CASH" && s !== "BTC" && s !== "ETH" && s !== "SOL")
      )
    ).slice(0, 8);

    const settled = await Promise.allSettled(
      unique.map(async (sym) => ({ sym, rows: await this.fetchTopHoldings(sym) }))
    );

    const map: Record<string, EtfConstituentWeight[]> = {};
    const liveResolvedSymbols: string[] = [];
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value.rows && r.value.rows.length > 0) {
        map[r.value.sym] = r.value.rows;
        liveResolvedSymbols.push(r.value.sym);
      }
    }
    return { map, liveResolvedSymbols };
  }
}
