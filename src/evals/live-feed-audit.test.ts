import { describe, expect, it } from "vitest";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";
import { FredMacroAdapter } from "@/infrastructure/market/fred-macro.adapter";
import { OfficialRssFeedAdapter } from "@/infrastructure/market/official-rss-feed.adapter";
import { SecEdgarAdapter } from "@/infrastructure/market/sec-edgar.adapter";
import { SecFundamentalsAdapter } from "@/infrastructure/market/sec-fundamentals.adapter";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";

const RUN_LIVE = process.env.LIVE_FEED_AUDIT === "1";

describe.skipIf(!RUN_LIVE)("Live External Feed Reality Audit (RSS / SEC EDGAR / FRED / Yahoo)", () => {
  it("audits live official RSS + GDELT feeds, SEC EDGAR filings & XBRL, FRED macro series, and Yahoo adjusted closes", async () => {
    const rss = new OfficialRssFeedAdapter();
    const sec = new SecEdgarAdapter();
    const xbrl = new SecFundamentalsAdapter();
    const fred = new FredMacroAdapter();
    const prices = new YahooBinancePriceAdapter();
    const auditor = new EvidenceAuditService();

    const t0 = Date.now();
    const [rssRes, secRes, xbrlRes, fredRes, yahooNvda, yahooGld, binanceBtc] =
      await Promise.allSettled([
        rss.fetchPrimaryArticles({
          query: "inflation rates gold treasury nvidia",
          lookbackDays: 14,
          maxItems: 60,
        }),
        sec.fetchRecentFilings({ ticker: "NVDA", lookbackDays: 90 }),
        xbrl.fetchFundamentals({ ticker: "NVDA" }),
        fred.fetchMacroSeries({
          seriesIds: ["DFII10", "DTWEXBGS", "DGS2", "BAMLH0A0HYM2"],
          lookbackDays: 30,
        }),
        prices.fetchPriceWindow({ symbol: "NVDA", lookbackDays: 30 }),
        prices.fetchPriceWindow({ symbol: "GLD", lookbackDays: 30 }),
        prices.fetchPriceWindow({ symbol: "BTC", lookbackDays: 30 }),
      ]);
    const totalMs = Date.now() - t0;

    console.log(`[LIVE FEED AUDIT] Completed parallel fetch in ${totalMs}ms`);

    if (rssRes.status === "fulfilled") {
      const { sourcesQueried, articles, warnings } = rssRes.value;
      const audit = auditor.audit({
        items: articles,
        query: "inflation rates gold treasury nvidia",
        dropUnverifiedNoise: true,
      });
      console.log("[LIVE RSS]", JSON.stringify({
        sourcesQueried,
        rawFetched: articles.length,
        warnings,
        keptLineages: audit.keptLineageCount,
        duplicatesCollapsed: audit.syndicatedDuplicatesCollapsed,
        noiseDropped: audit.noiseDomainsRejected,
        conflictsFound: audit.conflicts.length,
        sampleTitles: audit.lineages.slice(0, 6).map((l) => ({
          url: l.canonicalUrl.slice(0, 60),
          authority: l.authority,
          title: l.title.slice(0, 90),
          entities: l.entityIds,
        })),
      }, null, 2));
      expect(articles.length).toBeGreaterThan(0);
    } else {
      console.error("[LIVE RSS FAILED]", rssRes.reason);
      throw rssRes.reason;
    }

    if (secRes.status === "fulfilled") {
      console.log("[LIVE SEC EDGAR]", JSON.stringify({
        company: secRes.value.companyName,
        filingsCount: secRes.value.recentFilings.length,
        material8KCount: secRes.value.material8KCount,
        latest: secRes.value.recentFilings[0],
      }));
      expect(secRes.value.recentFilings.length).toBeGreaterThan(0);
    } else {
      console.error("[LIVE SEC EDGAR FAILED]", secRes.reason);
      throw secRes.reason;
    }

    if (xbrlRes.status === "fulfilled") {
      console.log("[LIVE SEC XBRL]", JSON.stringify({
        ticker: xbrlRes.value.ticker,
        asOf: xbrlRes.value.asOfFilingDate,
        revenueUsd: xbrlRes.value.latestAnnualRevenueUsd,
        netMarginPct: xbrlRes.value.netProfitMarginPct,
      }));
      expect(xbrlRes.value.latestAnnualRevenueUsd).toBeGreaterThan(0);
    } else {
      console.error("[LIVE SEC XBRL FAILED]", xbrlRes.reason);
      throw xbrlRes.reason;
    }

    if (fredRes.status === "fulfilled") {
      console.log("[LIVE FRED]", JSON.stringify(
        fredRes.value.map((s) => ({
          id: s.seriesId,
          windowEnd: s.windowEnd,
          endValue: s.endValue,
          delta: s.delta,
          points: s.points.length,
        }))
      ));
      expect(fredRes.value.length).toBeGreaterThanOrEqual(3);
    } else {
      console.error("[LIVE FRED FAILED]", fredRes.reason);
      throw fredRes.reason;
    }

    for (const [label, res] of [
      ["Yahoo NVDA", yahooNvda],
      ["Yahoo GLD", yahooGld],
      ["Binance BTC", binanceBtc],
    ] as const) {
      if (res.status === "fulfilled") {
        console.log(`[LIVE ${label}]`, JSON.stringify({
          symbol: res.value.resolvedSymbol,
          priceBasis: res.value.priceBasis,
          endClose: res.value.endClose,
          returnPct: res.value.returnPct,
          bars: res.value.bars.length,
          fetchedAt: res.value.fetchedAt,
        }));
        expect(res.value.bars.length).toBeGreaterThan(5);
      } else {
        console.error(`[LIVE ${label} FAILED]`, res.reason);
        throw res.reason;
      }
    }
  }, 45_000);
});
