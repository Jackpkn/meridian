import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorContext, InvestorProfile } from "@/core/domain/investor";
import { SuitabilityService } from "@/core/services/suitability.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";

function loadContext(slug: "david-chen" | "elena-vance"): InvestorContext {
  const profile = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
  const suitability = new SuitabilityService();
  return {
    profile,
    cashFlow: suitability.computeCashFlow(profile),
    globalRules: "",
    investorProfileMarkdown: "",
    skillsMarkdown: "",
    preferencesMarkdown: "",
    goalsMarkdown: "",
    livingMemoryMarkdown: "",
    periodLogMarkdown: "",
    sessionNotesMarkdown: "",
    files: [],
  };
}

describe("VisualBriefService", () => {
  const svc = new VisualBriefService();

  it("returns undefined when no analytical or portfolio tools executed", () => {
    const ctx = loadContext("david-chen");
    expect(svc.extract({ investorContext: ctx, toolOutputs: [] })).toBeUndefined();
    expect(
      svc.extract({
        investorContext: ctx,
        toolOutputs: [{ toolName: "investor_memory", output: { ok: true } }],
      })
    ).toBeUndefined();
  });

  it("extracts price sparkline with pinned primary catalysts, attribution + residual, causal chain, and mandate guardrails", () => {
    const ctx = loadContext("david-chen");
    const brief = svc.extract({
      investorContext: ctx,
      toolOutputs: [
        {
          toolName: "fetch_market_price_window",
          output: {
            resolvedSymbol: "GLD",
            currency: "USD",
            windowStart: "2026-11-10",
            windowEnd: "2026-11-20",
            returnPct: -10.98,
            peakHigh: 255,
            peakDate: "2026-11-10",
            troughLow: 224,
            troughDate: "2026-11-19",
            peakToTroughPct: -12.16,
            recentBars: [
              { date: "2026-11-10", close: 255 },
              { date: "2026-11-12", close: 249 },
              { date: "2026-11-15", close: 240 },
              { date: "2026-11-18", close: 230 },
              { date: "2026-11-20", close: 227 },
            ],
          },
        },
        {
          toolName: "fetch_primary_evidence",
          output: {
            lineages: [
              {
                canonicalUrl: "https://www.federalreserve.gov/fomc-minutes.htm",
                title: "FOMC Minutes Highlight Fiscal & Geoeconomic Risks",
                publishedAt: "2026-11-18T19:00:00Z",
                authority: "primary_official",
                temporalRelation: "concurrent_window",
              },
              {
                canonicalUrl: "https://randomblog.xyz/noise",
                title: "Clickbait Gold Rumor",
                publishedAt: "2026-11-18T20:00:00Z",
                authority: "unverified_noise",
                temporalRelation: "concurrent_window",
              },
            ],
          },
        },
        {
          toolName: "run_quant_attribution",
          output: {
            targetSymbol: "GLD",
            windowStart: "2026-11-10",
            windowEnd: "2026-11-20",
            actualReturnPct: -10.98,
            totalExplainedReturnPct: -7.29,
            unexplainedResidualPct: -3.69,
            rSquared: 0.68,
            factors: [
              {
                factorId: "BAMLH0A0HYM2",
                label: "HY Credit Spreads",
                unit: "pct_points",
                explainedReturnPct: -5.69,
                factorMoveOverWindow: 0.42,
                statisticallySignificant: true,
              },
              {
                factorId: "DTWEXBGS",
                label: "Broad US Dollar",
                unit: "percent",
                explainedReturnPct: -1.6,
                factorMoveOverWindow: 3.9,
                statisticallySignificant: true,
              },
            ],
          },
        },
        {
          toolName: "discover_cross_asset_drivers",
          output: {
            targetSymbol: "GLD",
            targetWindowReturnPct: -10.98,
            windowStart: "2026-11-10",
            windowEnd: "2026-11-20",
            directDrivers: [
              {
                symbol: "DXY",
                label: "US Dollar Index",
                windowReturnPct: 3.9,
                sameDayCorrelation: -0.62,
                driverLeadsBy1DayCorr: -0.2,
                statisticallySignificant: true,
                leadLagNote: "Contemporaneous",
                economicMechanism: "Stronger USD increases gold cost for foreign buyers",
              },
            ],
            indirectDrivers: [
              {
                symbol: "^VIX",
                label: "CBOE Volatility Index",
                windowReturnPct: 41.8,
                sameDayCorrelation: -0.58,
                driverLeadsBy1DayCorr: -0.3,
                statisticallySignificant: true,
                leadLagNote: "Contemporaneous",
                economicMechanism: "Volatility spikes trigger liquid safe-haven margin sales",
              },
            ],
          },
        },
        {
          toolName: "investor_financial_picture",
          output: {
            symbol: "GLD",
            movePct: -10.98,
            totalDollarImpactUsd: -47214,
            totalPortfolioImpactPct: -1.37,
            dipBuyHeadroomUsd: 86840,
          },
        },
      ],
    });

    expect(brief).toBeDefined();
    expect(brief?.priceChart?.points).toHaveLength(5);
    // Unverified noise blog must NEVER be pinned on the price chart
    expect(brief?.priceChart?.catalysts).toHaveLength(1);
    expect(brief?.priceChart?.catalysts[0].title).toContain("FOMC Minutes");

    // Attribution chart includes residual explicitly
    expect(brief?.attributionChart?.bars.map((b) => b.id)).toContain(
      "unexplained_residual"
    );
    expect(brief?.attributionChart?.unexplainedResidualPct).toBe(-3.69);

    // Causal chain captures both direct & indirect drivers
    expect(brief?.causalChain?.drivers).toHaveLength(2);
    expect(brief?.causalChain?.drivers.some((d) => d.relationType === "indirect")).toBe(
      true
    );

    // Portfolio guardrails capture dollar impact + David Chen's excluded crypto
    expect(brief?.portfolioGuardrails?.impactSummary?.dollarImpactUsd).toBe(-47214);
    const cryptoMetric = brief?.portfolioGuardrails?.metrics.find(
      (m) => m.id === "crypto"
    );
    expect(cryptoMetric?.status).toBe("excluded");
  });
});
