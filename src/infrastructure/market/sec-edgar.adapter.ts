import type { SecFilingItem, SecFilingsSnapshot } from "@/core/domain/cross-asset";
import type { SecFilingsPort } from "@/core/ports/cross-asset";

interface TickerMapEntry {
  cik_str: number;
  ticker: string;
  title: string;
}

const KEY_FORMS = new Set(["8-K", "10-Q", "10-K", "6-K", "20-F", "4", "SC 13D", "SC 13G"]);

let cachedTickerToCik: Map<string, { cik: string; title: string }> | null = null;

/**
 * Live official SEC EDGAR filings adapter (zero API key; uses standard SEC User-Agent policy).
 * Resolves any US public ticker to CIK and retrieves recent 8-K, 10-Q, 10-K, and Form 4 filings.
 */
export class SecEdgarAdapter implements SecFilingsPort {
  readonly providerName = "U.S. SEC EDGAR Official API";

  constructor(private readonly userAgent?: string) {}

  private headers(): Record<string, string> {
    return {
      "User-Agent":
        this.userAgent?.trim() || "MeridianFinancialIntelligence research@meridian.ai",
      Accept: "application/json",
    };
  }

  private async resolveTicker(
    ticker: string,
    signal?: AbortSignal
  ): Promise<{ cik: string; title: string }> {
    const clean = ticker.trim().toUpperCase();
    if (!cachedTickerToCik) {
      const res = await fetch("https://www.sec.gov/files/company_tickers.json", {
        signal,
        headers: this.headers(),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`SEC ticker directory HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, TickerMapEntry>;
      const map = new Map<string, { cik: string; title: string }>();
      for (const entry of Object.values(json)) {
        if (entry?.ticker && entry?.cik_str !== undefined) {
          map.set(entry.ticker.toUpperCase(), {
            cik: String(entry.cik_str).padStart(10, "0"),
            title: entry.title,
          });
        }
      }
      cachedTickerToCik = map;
    }

    const match = cachedTickerToCik.get(clean);
    if (!match) {
      throw new Error(`Ticker '${clean}' not found in SEC EDGAR company directory.`);
    }
    return match;
  }

  async fetchRecentFilings(params: {
    ticker: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<SecFilingsSnapshot> {
    const clean = params.ticker.trim().toUpperCase();
    const days = Math.min(365, Math.max(7, Math.round(params.lookbackDays)));
    const { cik, title } = await this.resolveTicker(clean, params.signal);

    const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
    const res = await fetch(url, {
      signal: params.signal,
      headers: this.headers(),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`SEC EDGAR submissions HTTP ${res.status} for ${clean}`);

    const data = (await res.json()) as {
      name?: string;
      sicDescription?: string;
      filings?: {
        recent?: {
          accessionNumber?: string[];
          filingDate?: string[];
          reportDate?: string[];
          form?: string[];
          primaryDocument?: string[];
          primaryDocDescription?: string[];
        };
      };
    };

    const recent = data.filings?.recent;
    const forms = recent?.form ?? [];
    const dates = recent?.filingDate ?? [];
    const reportDates = recent?.reportDate ?? [];
    const accs = recent?.accessionNumber ?? [];
    const docs = recent?.primaryDocument ?? [];
    const descs = recent?.primaryDocDescription ?? [];

    const cutoffIso = new Date(Date.now() - days * 24 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const cikNumeric = String(Number(cik));

    let material8KCount = 0;
    let insiderForm4Count = 0;
    const items: SecFilingItem[] = [];

    for (let i = 0; i < forms.length; i++) {
      const filingDate = dates[i] ?? "";
      if (!filingDate || filingDate < cutoffIso) continue;
      const form = forms[i] ?? "";
      if (!KEY_FORMS.has(form)) continue;

      if (form === "8-K" || form === "6-K") material8KCount++;
      if (form === "4") insiderForm4Count++;

      const acc = accs[i] ?? "";
      const accNoDash = acc.replace(/-/g, "");
      const doc = docs[i] ?? "";
      items.push({
        form,
        filingDate,
        reportDate: reportDates[i] || null,
        accessionNumber: acc,
        description: descs[i] || `${form} filing`,
        url: doc
          ? `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accNoDash}/${doc}`
          : `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}`,
      });
      if (items.length >= 20) break;
    }

    return {
      ticker: clean,
      cik,
      companyName: data.name || title,
      sicDescription: data.sicDescription || "Public Issuer",
      lookbackDays: days,
      material8KCount,
      insiderForm4Count,
      recentFilings: items,
      sourceUrl: `https://www.sec.gov/edgar/browse/?CIK=${cik}`,
    };
  }
}
