import type { MacroDriverSnapshot, MacroSeriesPoint } from "@/core/domain/market";
import type { MacroSeriesPort } from "@/core/ports/market";

interface SeriesMeta {
  label: string;
  unit: MacroDriverSnapshot["unit"];
}

export const FRED_SERIES_CATALOG: Record<string, SeriesMeta> = {
  DFII10: { label: "US 10Y TIPS Real Yield", unit: "pct_points" },
  DTWEXBGS: { label: "Nominal Broad US Dollar Index", unit: "index" },
  DGS2: { label: "US 2Y Treasury Yield", unit: "pct_points" },
  DGS10: { label: "US 10Y Treasury Yield", unit: "pct_points" },
  T10YIE: { label: "US 10Y Breakeven Inflation", unit: "pct_points" },
  VIXCLS: { label: "CBOE VIX Volatility Index", unit: "index" },
  DFF: { label: "Effective Federal Funds Rate", unit: "pct_points" },
  BAMLH0A0HYM2: { label: "US High-Yield Credit Spread (OAS)", unit: "pct_points" },
  DCOILWTICO: { label: "WTI Crude Oil Spot Price", unit: "usd" },
  DEXJPUS: { label: "USD / Japanese Yen Spot FX", unit: "index" },
  DEXUSEU: { label: "EUR / US Dollar Spot FX", unit: "index" },
  DEXUSUK: { label: "GBP / US Dollar Spot FX", unit: "index" },
  DEXINUS: { label: "USD / Indian Rupee Spot FX", unit: "index" },
  IRLTLT01JPM156N: { label: "Japan 10Y Government Bond Yield", unit: "pct_points" },
  IRLTLT01EZM156N: { label: "Eurozone 10Y Government Bond Yield", unit: "pct_points" },
};

export const DEFAULT_GOLD_MACRO_SERIES = ["DFII10", "DTWEXBGS", "DGS2", "T10YIE"];

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Official Federal Reserve Bank of St. Louis (FRED) adapter.
 * Uses the official JSON API when FRED_API_KEY is configured, or FRED's official public CSV
 * graph endpoint (`fred.stlouisfed.org/graph/fredgraph.csv`) with zero API key.
 */
export class FredMacroAdapter implements MacroSeriesPort {
  readonly providerName = "Federal Reserve Bank of St. Louis (FRED)";

  constructor(private readonly apiKey?: string) {}

  async fetchMacroSeries(params: {
    seriesIds: string[];
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<MacroDriverSnapshot[]> {
    const ids =
      params.seriesIds.length > 0 ? params.seriesIds : DEFAULT_GOLD_MACRO_SERIES;
    const calendarDays = Math.max(20, Math.round(params.lookbackDays * 1.6));
    const startDate = isoDaysAgo(calendarDays);

    const results = await Promise.allSettled(
      ids.map((id) => this.fetchSingleSeries(id.trim().toUpperCase(), startDate, params.signal))
    );

    const snapshots: MacroDriverSnapshot[] = [];
    for (const r of results) {
      if (r.status === "fulfilled" && r.value) snapshots.push(r.value);
    }
    return snapshots;
  }

  private async fetchSingleSeries(
    seriesId: string,
    startDate: string,
    signal?: AbortSignal
  ): Promise<MacroDriverSnapshot | null> {
    const points = this.apiKey
      ? await this.fetchViaJsonApi(seriesId, startDate, this.apiKey, signal)
      : await this.fetchViaPublicCsv(seriesId, startDate, signal);

    if (points.length < 2) return null;

    const first = points[0];
    const last = points[points.length - 1];
    const delta = Number((last.value - first.value).toFixed(4));
    const deltaPct =
      first.value !== 0
        ? Number((((last.value - first.value) / Math.abs(first.value)) * 100).toFixed(2))
        : 0;
    const meta = FRED_SERIES_CATALOG[seriesId] ?? {
      label: seriesId,
      unit: "index" as const,
    };

    return {
      seriesId,
      label: meta.label,
      unit: meta.unit,
      source: `https://fred.stlouisfed.org/series/${seriesId}`,
      windowStart: first.date,
      windowEnd: last.date,
      startValue: first.value,
      endValue: last.value,
      delta,
      deltaPct,
      points,
    };
  }

  private async fetchViaJsonApi(
    seriesId: string,
    startDate: string,
    apiKey: string,
    signal?: AbortSignal
  ): Promise<MacroSeriesPoint[]> {
    const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(seriesId)}&observation_start=${startDate}&api_key=${encodeURIComponent(apiKey)}&file_type=json`;
    const res = await fetch(url, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`FRED API HTTP ${res.status} for ${seriesId}`);

    const data = (await res.json()) as {
      observations?: Array<{ date: string; value: string }>;
    };
    const points: MacroSeriesPoint[] = [];
    for (const obs of data.observations ?? []) {
      const val = Number(obs.value);
      if (!obs.date || !Number.isFinite(val)) continue;
      points.push({ date: obs.date, value: val });
    }
    return points;
  }

  private async fetchViaPublicCsv(
    seriesId: string,
    startDate: string,
    signal?: AbortSignal
  ): Promise<MacroSeriesPoint[]> {
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}&cosd=${startDate}`;
    const res = await fetch(url, {
      signal,
      cache: "no-store",
      headers: { "User-Agent": "MeridianFinancialIntelligence/1.0" },
    });
    if (!res.ok) throw new Error(`FRED CSV HTTP ${res.status} for ${seriesId}`);
    const csv = await res.text();
    const lines = csv.trim().split("\n").slice(1);
    const points: MacroSeriesPoint[] = [];

    for (const line of lines) {
      const [date, rawVal] = line.split(",");
      const val = Number(rawVal);
      if (!date || !rawVal || rawVal.trim() === "." || !Number.isFinite(val)) {
        continue;
      }
      points.push({ date: date.trim(), value: val });
    }
    return points;
  }
}
