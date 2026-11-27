import type { CompanyFundamentals } from "@/core/domain/decision";
import type { FundamentalsPort } from "@/core/ports/fundamentals";

interface XbrlFact {
  start?: string;
  end?: string;
  val?: number;
  form?: string;
  filed?: string;
  fp?: string;
  fy?: number;
}

interface TickerEntry {
  cik_str: number;
  ticker: string;
  title: string;
}

let cachedDirectory: Map<string, { cik: string; title: string }> | null = null;

function isFullYearDuration(f: XbrlFact): boolean {
  if (!f.start || !f.end) return true;
  const days = (Date.parse(f.end) - Date.parse(f.start)) / (24 * 3600 * 1000);
  return Number.isFinite(days) && days >= 330 && days <= 385;
}

function pickLatestAnnualFacts(
  usGaap: Record<string, { units?: Record<string, XbrlFact[]> }>,
  tags: string[],
  unitKey: string
): XbrlFact[] {
  // Merge across all equivalent GAAP tags (issuers frequently migrate tags across fiscal years)
  const combined: XbrlFact[] = [];
  for (const tag of tags) {
    const raw = usGaap[tag]?.units?.[unitKey];
    if (!raw) continue;
    for (const f of raw) {
      if (
        typeof f.val === "number" &&
        Boolean(f.end) &&
        (f.form === "10-K" || f.form === "20-F") &&
        (!f.fp || f.fp === "FY") &&
        isFullYearDuration(f)
      ) {
        combined.push(f);
      }
    }
  }

  combined.sort(
    (a, b) =>
      (b.end || "").localeCompare(a.end || "") ||
      (b.filed || "").localeCompare(a.filed || "")
  );

  // Deduplicate by fiscal year-end date (keeping most recently filed value)
  const byEnd = new Map<string, XbrlFact>();
  for (const f of combined) {
    if (!byEnd.has(f.end!)) byEnd.set(f.end!, f);
  }
  return Array.from(byEnd.values());
}

function pickLatestPointInTimeFact(
  usGaap: Record<string, { units?: Record<string, XbrlFact[]> }>,
  tags: string[],
  unitKey: string
): XbrlFact | null {
  const combined: XbrlFact[] = [];
  for (const tag of tags) {
    const raw = usGaap[tag]?.units?.[unitKey];
    if (!raw) continue;
    for (const f of raw) {
      if (
        typeof f.val === "number" &&
        Boolean(f.end) &&
        (f.form === "10-K" || f.form === "10-Q" || f.form === "20-F")
      ) {
        combined.push(f);
      }
    }
  }
  combined.sort(
    (a, b) =>
      (b.end || "").localeCompare(a.end || "") ||
      (b.filed || "").localeCompare(a.filed || "")
  );
  return combined[0] ?? null;
}

/**
 * Live official SEC EDGAR XBRL CompanyFacts adapter (100% free, zero API key).
 * Extracts audited GAAP revenue, net income, margins, operating cash flow, cash, debt, and EPS.
 */
export class SecFundamentalsAdapter implements FundamentalsPort {
  readonly providerName = "U.S. SEC EDGAR XBRL CompanyFacts";

  constructor(private readonly userAgent?: string) {}

  private headers(): Record<string, string> {
    return {
      "User-Agent":
        this.userAgent?.trim() || "MeridianFinancialIntelligence research@meridian.ai",
      Accept: "application/json",
    };
  }

  private async resolveCik(ticker: string, signal?: AbortSignal) {
    const clean = ticker.trim().toUpperCase();
    if (!cachedDirectory) {
      const res = await fetch("https://www.sec.gov/files/company_tickers.json", {
        signal,
        headers: this.headers(),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`SEC directory HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, TickerEntry>;
      const map = new Map<string, { cik: string; title: string }>();
      for (const e of Object.values(json)) {
        if (e?.ticker && e?.cik_str !== undefined) {
          map.set(e.ticker.toUpperCase(), {
            cik: String(e.cik_str).padStart(10, "0"),
            title: e.title,
          });
        }
      }
      cachedDirectory = map;
    }
    const found = cachedDirectory.get(clean);
    if (!found) throw new Error(`Ticker '${clean}' not found in SEC XBRL directory.`);
    return found;
  }

  async fetchFundamentals(params: {
    ticker: string;
    signal?: AbortSignal;
  }): Promise<CompanyFundamentals> {
    const clean = params.ticker.trim().toUpperCase();
    const { cik, title } = await this.resolveCik(clean, params.signal);
    const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;

    const res = await fetch(url, {
      signal: params.signal,
      headers: this.headers(),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`SEC XBRL HTTP ${res.status} for ${clean}`);

    const json = (await res.json()) as {
      entityName?: string;
      facts?: {
        "us-gaap"?: Record<string, { units?: Record<string, XbrlFact[]> }>;
      };
    };

    const gaap = json.facts?.["us-gaap"] ?? {};

    const revFacts = pickLatestAnnualFacts(
      gaap,
      [
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenues",
        "SalesRevenueNet",
      ],
      "USD"
    );
    const niFacts = pickLatestAnnualFacts(gaap, ["NetIncomeLoss"], "USD");
    const ocfFacts = pickLatestAnnualFacts(
      gaap,
      ["NetCashProvidedByUsedInOperatingActivities"],
      "USD"
    );
    const epsFacts = pickLatestAnnualFacts(
      gaap,
      ["EarningsPerShareDiluted"],
      "USD/shares"
    );
    const cashFact = pickLatestPointInTimeFact(
      gaap,
      [
        "CashAndCashEquivalentsAtCarryingValue",
        "CashCashEquivalentsAndShortTermInvestments",
      ],
      "USD"
    );
    const debtFact = pickLatestPointInTimeFact(
      gaap,
      ["LongTermDebtNoncurrent", "LongTermDebt"],
      "USD"
    );

    const latestRev = revFacts[0]?.val ?? null;
    const priorRev = revFacts[1]?.val ?? null;
    const revGrowth =
      latestRev !== null && priorRev !== null && priorRev > 0
        ? Number((((latestRev - priorRev) / priorRev) * 100).toFixed(2))
        : null;

    const latestNi = niFacts[0]?.val ?? null;
    const netMargin =
      latestNi !== null && latestRev !== null && latestRev > 0
        ? Number(((latestNi / latestRev) * 100).toFixed(2))
        : null;

    const cashVal = cashFact?.val ?? null;
    const debtVal = debtFact?.val ?? null;
    const debtToCash =
      debtVal !== null && cashVal !== null && cashVal > 0
        ? Number((debtVal / cashVal).toFixed(2))
        : null;

    return {
      ticker: clean,
      cik,
      entityName: json.entityName || title,
      provider: this.providerName,
      sourceUrl: `https://www.sec.gov/edgar/browse/?CIK=${cik}`,
      asOfFilingDate: revFacts[0]?.filed ?? cashFact?.filed ?? null,
      latestAnnualRevenueUsd: latestRev,
      priorAnnualRevenueUsd: priorRev,
      revenueYoYGrowthPct: revGrowth,
      latestAnnualNetIncomeUsd: latestNi,
      netProfitMarginPct: netMargin,
      operatingCashFlowUsd: ocfFacts[0]?.val ?? null,
      cashAndEquivalentsUsd: cashVal,
      longTermDebtUsd: debtVal,
      debtToCashRatio: debtToCash,
      dilutedEps: epsFacts[0]?.val ?? null,
    };
  }
}
