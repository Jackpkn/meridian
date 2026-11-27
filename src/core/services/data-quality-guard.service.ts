import type { CompanyFundamentals } from "../domain/decision";
import type { InvestorProfile } from "../domain/investor";
import type { MacroDriverSnapshot, MarketMoveWindow } from "../domain/market";

/**
 * Deterministic Data Freshness & Sanity Guardrails (zero I/O):
 * Catches stale filings, FRED date lag vs. market prices, impossible accounting ratios,
 * and unadjusted stock-split / bad-tick spikes before they distort analysis.
 */
export class DataQualityGuardService {
  checkFundamentals(f: CompanyFundamentals): string[] {
    const warnings: string[] = [];

    if (f.asOfFilingDate) {
      const ageDays =
        (Date.now() - Date.parse(f.asOfFilingDate)) / (24 * 3600 * 1000);
      if (Number.isFinite(ageDays) && ageDays > 460) {
        warnings.push(
          `STALE_FILING: Latest SEC XBRL annual filing for ${f.ticker} is dated ${f.asOfFilingDate} (${Math.round(ageDays)} days old).`
        );
      }
    }

    if (f.netProfitMarginPct !== null && (f.netProfitMarginPct > 95 || f.netProfitMarginPct < -250)) {
      warnings.push(
        `SANITY_MARGIN: ${f.ticker} computed net profit margin (${f.netProfitMarginPct}%) is outside normal bounds — verify XBRL tag period alignment.`
      );
    }

    if (f.latestAnnualRevenueUsd !== null && f.latestAnnualRevenueUsd < 0) {
      warnings.push(`SANITY_REVENUE: Negative annual revenue reported for ${f.ticker}.`);
    }

    if (f.cashAndEquivalentsUsd !== null && f.cashAndEquivalentsUsd < 0) {
      warnings.push(`SANITY_CASH: Negative cash balance reported for ${f.ticker}.`);
    }

    return warnings;
  }

  checkPriceWindow(win: MarketMoveWindow): string[] {
    const warnings: string[] = [];
    if (win.bars.length < 5) {
      warnings.push(
        `LOW_SAMPLE: Only ${win.bars.length} price bars available for ${win.resolvedSymbol}.`
      );
    }

    // Check for extreme single-day jump (>35% on non-crypto) indicating possible unadjusted split or bad tick
    const isCrypto = /USDT$|BTC|ETH|SOL/.test(win.resolvedSymbol.toUpperCase());
    if (!isCrypto) {
      for (let i = 1; i < win.bars.length; i++) {
        const prev = win.bars[i - 1].close;
        const curr = win.bars[i].close;
        if (prev > 0) {
          const dayRet = Math.abs(((curr - prev) / prev) * 100);
          if (dayRet > 35) {
            warnings.push(
              `EXTREME_TICK: ${win.resolvedSymbol} moved ${dayRet.toFixed(1)}% in a single day on ${win.bars[i].date} — verify whether a stock split or quote error occurred.`
            );
            break;
          }
        }
      }
    }

    return warnings;
  }

  checkMacroLag(
    macroSeries: MacroDriverSnapshot[],
    referenceEndDate?: string
  ): string[] {
    const warnings: string[] = [];
    const refMs = referenceEndDate ? Date.parse(referenceEndDate) : Date.now();
    if (Number.isNaN(refMs)) return warnings;

    for (const s of macroSeries) {
      const endMs = Date.parse(s.windowEnd);
      if (Number.isNaN(endMs)) continue;
      const lagDays = Math.round((refMs - endMs) / (24 * 3600 * 1000));
      if (lagDays >= 4) {
        warnings.push(
          `DATA_LAG: Official FRED series ${s.seriesId} (${s.label}) ends ${s.windowEnd} (${lagDays} days behind ${referenceEndDate ?? "today"}).`
        );
      }
    }
    return warnings;
  }

  /**
   * Checks investor profile freshness and data provenance (self-reported vs broker-synced)
   * so stale or unconfirmed financial snapshots trigger explicit Gate 1 cautions.
   */
  checkProfileFreshness(profile: InvestorProfile, referenceDateIso?: string): string[] {
    const warnings: string[] = [];
    const refMs = referenceDateIso ? Date.parse(referenceDateIso) : Date.now();
    const asOfStr = profile.dataProvenance?.confirmedAt ?? profile.asOf;
    const asOfMs = Date.parse(asOfStr);

    if (Number.isFinite(asOfMs) && Number.isFinite(refMs)) {
      const ageDays = Math.floor((refMs - asOfMs) / (24 * 3600 * 1000));
      if (ageDays > 90) {
        warnings.push(
          `PROFILE_STALE: Investor profile for ${profile.displayName} was last confirmed ${ageDays} days ago (${asOfStr.slice(0, 10)}) — verify current income, liabilities, and cash before sizing.`
        );
      }
    }

    const source = profile.dataProvenance?.source ?? "self_reported";
    if (source === "self_reported") {
      const hasAnyBrokerHolding = profile.portfolio.holdings.some(
        (h) => h.provenance?.source === "broker_csv" || h.provenance?.source === "alpaca_api"
      );
      if (!hasAnyBrokerHolding) {
        warnings.push(
          `PROFILE_SELF_REPORTED: Holdings and cash flow for ${profile.displayName} are self-reported (not yet reconciled against a broker CSV or read-only broker feed).`
        );
      }
    }

    return warnings;
  }

  /** Inspects arbitrary tool result payloads from a completed run to surface any quality/lag warnings. */
  inspectToolPayloads(
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): string[] {
    const warnings: string[] = [];
    let latestPriceDate: string | undefined;

    for (const { toolName, output } of toolOutputs) {
      if (!output || typeof output !== "object") continue;
      const obj = output as Record<string, unknown>;

      if (toolName === "fetch_market_price_window" && typeof obj.windowEnd === "string") {
        if (!latestPriceDate || obj.windowEnd > latestPriceDate) {
          latestPriceDate = obj.windowEnd;
        }
        if (Array.isArray(obj.recentBars) && obj.recentBars.length < 3) {
          warnings.push(`LOW_SAMPLE: Very few recent bars returned for ${String(obj.resolvedSymbol ?? "")}.`);
        }
      }

      if (toolName === "fetch_company_fundamentals") {
        warnings.push(...this.checkFundamentals(obj as unknown as CompanyFundamentals));
      }

      if (Array.isArray(obj.dataQualityWarnings)) {
        for (const w of obj.dataQualityWarnings) warnings.push(String(w));
      }
    }

    for (const { toolName, output } of toolOutputs) {
      if (toolName !== "fetch_macro_drivers" || !output || typeof output !== "object") continue;
      const drivers = (output as { drivers?: Array<{ seriesId: string; label: string; windowEnd: string }> }).drivers;
      if (!Array.isArray(drivers)) continue;
      const refMs = latestPriceDate ? Date.parse(latestPriceDate) : Date.now();
      for (const d of drivers) {
        const endMs = Date.parse(d.windowEnd);
        if (Number.isNaN(endMs) || Number.isNaN(refMs)) continue;
        const lag = Math.round((refMs - endMs) / (24 * 3600 * 1000));
        if (lag >= 4) {
          warnings.push(
            `DATA_LAG: FRED ${d.seriesId} (${d.label}) latest observation is ${d.windowEnd} (${lag} days behind market price bar ${latestPriceDate ?? "today"}).`
          );
        }
      }
    }

    return Array.from(new Set(warnings));
  }
}
