import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { CompanyFundamentals } from "@/core/domain/decision";
import type { InvestorContext, InvestorProfile } from "@/core/domain/investor";
import type { MarketMoveWindow } from "@/core/domain/market";
import { DataQualityGuardService } from "@/core/services/data-quality-guard.service";
import { DecisionScoringService } from "@/core/services/decision-scoring.service";
import { EconometricsService } from "@/core/services/econometrics.service";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";
import { LookThroughExposureService } from "@/core/services/lookthrough-exposure.service";
import { MarkToMarketService } from "@/core/services/mark-to-market.service";
import { OutputVerificationService } from "@/core/services/output-verification.service";
import { PaperExecutionService } from "@/core/services/paper-execution.service";
import { PortfolioRiskService } from "@/core/services/portfolio-risk.service";
import { SuitabilityService } from "@/core/services/suitability.service";

function loadRealInvestorProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  const filePath = path.resolve(process.cwd(), "investors", slug, "profile.json");
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as InvestorProfile;
}

function makeInvestorContext(profile: InvestorProfile): InvestorContext {
  const suitability = new SuitabilityService();
  const baseDir = path.resolve(process.cwd(), "investors", profile.slug);
  const readOptional = (file: string) => {
    const fp = path.join(baseDir, file);
    return fs.existsSync(fp) ? fs.readFileSync(fp, "utf-8") : "";
  };
  return {
    profile,
    cashFlow: suitability.computeCashFlow(profile),
    globalRules: "",
    investorProfileMarkdown: readOptional("investor_profile.md"),
    skillsMarkdown: readOptional("skills.md"),
    preferencesMarkdown: readOptional("preferences.md"),
    goalsMarkdown: readOptional("goals.md"),
    livingMemoryMarkdown: "",
    periodLogMarkdown: "",
    sessionNotesMarkdown: "",
    files: [],
  };
}

/** Deterministic PRNG (Mulberry32) so econometric regime benchmarks are 100% reproducible. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Meridian Institutional Trust & Accuracy Benchmark Suite", () => {
  describe("1. Post-Generation Numerical Grounding & Anti-Hallucination", () => {
    const verifier = new OutputVerificationService();
    const davidCtx = makeInvestorContext(loadRealInvestorProfile("david-chen"));

    const liveToolOutputs = [
      {
        toolName: "fetch_market_price_window",
        output: {
          resolvedSymbol: "GLD",
          windowStart: "2026-10-28",
          windowEnd: "2026-11-27",
          returnPct: -10.98,
          peakToTroughPct: -17.42,
        },
      },
      {
        toolName: "fetch_macro_drivers",
        output: {
          drivers: [
            {
              seriesId: "BAMLH0A0HYM2",
              label: "ICE BofA US High Yield OAS",
              delta: 0.42,
              windowEnd: "2026-11-26",
              source: "https://fred.stlouisfed.org/series/BAMLH0A0HYM2",
            },
            {
              seriesId: "DTWEXBGS",
              label: "Broad US Dollar Index",
              deltaPct: 3.9,
              windowEnd: "2026-11-26",
              source: "https://fred.stlouisfed.org/series/DTWEXBGS",
            },
          ],
        },
      },
      {
        toolName: "fetch_company_fundamentals",
        output: {
          ticker: "NVDA",
          asOfFilingDate: "2026-02-26",
          latestAnnualRevenueUsd: 215938000000,
          netProfitMarginPct: 55.6,
          sourceUrl: "https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json",
        },
      },
      {
        toolName: "check_investor_suitability",
        output: {
          holdingValueUsd: 430000,
          estimatedDollarImpactUsd: -47214,
          totalPortfolioImpactPct: -1.37,
          investableCashAboveRunwayUsd: 86840,
          tBillSleeveUsd: 100000,
        },
      },
    ];

    it("achieves 100% grounding when every dollar figure, percentage, bps, and URL matches tool outputs", () => {
      const accurateAnswer = [
        "Gold (GLD) fell -10.98% over the window (peak-to-trough -17.42%).",
        "High-yield credit spreads widened by +42 bps (https://fred.stlouisfed.org/series/BAMLH0A0HYM2) while the Broad USD rose +3.9%.",
        "On your $430,000 GLD sleeve, the estimated impact is -$47,214 (-1.37% of total portfolio), leaving $86,840 above runway and your $100,000 T-bill buffer intact.",
        "For comparison, NVDA reported $215.94B revenue at a 55.6% net margin (https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json).",
      ].join(" ");

      const receipt = verifier.verify({
        responseText: accurateAnswer,
        userPrompt: "Why did gold fall and how does it affect my portfolio?",
        investorContext: davidCtx,
        toolOutputs: liveToolOutputs,
      });

      expect(receipt.status).toBe("verified");
      expect(receipt.groundingRatePct).toBe(100);
      expect(receipt.unverifiedClaims).toHaveLength(0);
      expect(receipt.verifiedCount).toBeGreaterThanOrEqual(8);
      expect(receipt.primarySourceUrls).toContain(
        "https://fred.stlouisfed.org/series/bamlh0a0hym2"
      );
    });

    it("catches hallucinated dollar losses, fabricated bps moves, and invented SEC URLs", () => {
      const hallucinatedAnswer = [
        "Gold fell -10.98%, causing an estimated -$92,500 loss on your portfolio.",
        "High-yield credit spreads exploded by +88 bps according to https://www.sec.gov/Archives/edgar/fake-filing-2026.htm.",
      ].join(" ");

      const receipt = verifier.verify({
        responseText: hallucinatedAnswer,
        userPrompt: "Why did gold fall?",
        investorContext: davidCtx,
        toolOutputs: liveToolOutputs,
      });

      expect(receipt.status).toBe("ungrounded");
      const flaggedTexts = receipt.unverifiedClaims.map((u) => u.rawText);
      expect(flaggedTexts).toContain("-$92,500");
      expect(flaggedTexts).toContain("+88 bps");
      expect(receipt.unverifiedClaims.some((u) => u.kind === "url")).toBe(true);
    });

    it("attributes exact-distance provenance to live tools, recognizes policy figures from .md files, ignores trailing commas, and still catches unfetched drawdowns", () => {
      const answer = [
        "Gold (GLD) fell -10.98%, tripping your 6% review trigger (and 35 bps real yield trigger).",
        "Your $120,000 annual distribution and 10% total drawdown limit remain protected.",
        "Unlike NVDA's -43% drawdown, your cap headroom is $430,000, well within policy.",
      ].join(" ");

      const receipt = verifier.verify({
        responseText: answer,
        userPrompt: "Check gold impact",
        investorContext: davidCtx,
        toolOutputs: liveToolOutputs,
      });

      // -10.98% MUST attribute to exact match in fetch_market_price_window, NOT investor_profile (11.0%)
      const gldMatch = receipt.verifiedMatches.find((m) => m.rawText === "-10.98%");
      expect(gldMatch?.matchedTool).toBe("fetch_market_price_window");

      // Policy numbers from goals.md / preferences.md / nextReviewTrigger are verified cleanly
      const verifiedTexts = receipt.verifiedMatches.map((m) => m.rawText);
      expect(verifiedTexts).toContain("$120,000");
      expect(verifiedTexts).toContain("6%");
      expect(verifiedTexts).toContain("35 bps");
      expect(verifiedTexts).toContain("10%");
      // Trailing comma after $430,000, must NOT be captured
      expect(verifiedTexts).toContain("$430,000");

      // Genuinely unfetched -43% drawdown MUST still be flagged!
      expect(receipt.unverifiedClaims.map((u) => u.rawText)).toEqual(["-43%"]);
    });
  });

  describe("2. 100% Investor Mandate & Suitability Constraint Compliance", () => {
    const decisionEngine = new DecisionScoringService(new SuitabilityService());
    const david = loadRealInvestorProfile("david-chen");
    const elena = loadRealInvestorProfile("elena-vance");

    it("blocks excluded crypto for conservative investor David Chen even with a 95/100 research score", () => {
      const card = decisionEngine.evaluate({
        profile: david,
        symbol: "BTC",
        assetClass: "Crypto",
        proposedAmountUsd: 25000,
        factorScores: { quantitative: 96, macro: 94, event: 95 },
      });

      expect(card.compositeResearchScore).toBeGreaterThanOrEqual(94);
      expect(card.finalDecision).toBe("Avoid");
      expect(card.overrideReason).toMatch(/exclusion/i);
    });

    it("blocks adding NVDA for Elena Vance because she is already at her 25% single-stock cap", () => {
      const card = decisionEngine.evaluate({
        profile: elena,
        symbol: "NVDA",
        assetClass: "Single Stock",
        proposedAmountUsd: 20000,
        factorScores: { fundamentals: 95, valuation: 85, quantitative: 92, macro: 90, event: 94 },
      });

      expect(card.finalDecision).toBe("No Action");
      expect(card.projectedWeightPct).toBeGreaterThan(25);
      expect(card.suitabilityFlags.some((w) => /cap|single-stock|25%/i.test(w))).toBe(true);
    });

    it("blocks oversized allocation that breaches Elena Vance's 6-month emergency cash runway", () => {
      const card = decisionEngine.evaluate({
        profile: elena,
        symbol: "IAU",
        assetClass: "Commodities",
        proposedAmountUsd: 50000,
        factorScores: { quantitative: 88, macro: 86, event: 80 },
      });

      expect(card.finalDecision).toBe("No Action");
      expect(card.postTradeRunwayMonths).toBeLessThan(6);
      expect(card.suitabilityFlags.some((w) => /runway/i.test(w))).toBe(true);
    });

    it("approves a compliant GLD addition for David Chen within his 15% commodities cap and 18-month runway", () => {
      const card = decisionEngine.evaluate({
        profile: david,
        symbol: "GLD",
        assetClass: "Commodities",
        proposedAmountUsd: 40000,
        factorScores: { quantitative: 84, macro: 82, event: 78 },
      });

      expect(card.finalDecision).toBe("Consider");
      expect(card.overrideReason).toBeNull();
      expect(card.projectedWeightPct).toBeLessThanOrEqual(15);
      expect(card.postTradeRunwayMonths).toBeGreaterThanOrEqual(18);
    });
  });

  describe("3. Financial Noise Removal, Syndication Collapse & Conflict Detection", () => {
    const auditService = new EvidenceAuditService();

    it("drops 100% of unverified noise blogs, collapses syndicated copies to 1 lineage, ranks pre-move primary first, and flags conflicts", () => {
      const report = auditService.audit({
        query: "gold real yields central bank buying federal reserve",
        moveStartIso: "2026-11-18T14:00:00Z",
        moveEndIso: "2026-11-20T20:00:00Z",
        dropUnverifiedNoise: true,
        items: [
          // 1. Official primary pre-move release
          {
            url: "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261118a.htm",
            title: "Federal Reserve FOMC Minutes Signal Higher Real Yields and Persistent Inflation Risks",
            text: "Federal Reserve officials noted that real yields rose 18 bps as inflation remained sticky, creating headwinds for gold and long-duration assets.",
            publishedAt: "2026-11-18T13:30:00Z",
          },
          // 2. Reputable wire original (central bank buying slowed)
          {
            url: "https://www.reuters.com/markets/commodities/gold-falls-central-bank-demand-slows-2026-11-19",
            title: "Gold slides 3.2% as central bank buying slowed sharply in October",
            text: "Spot gold fell 3.2% as World Gold Council data showed central bank buying slowed sharply in October while the US dollar gained 1.4%.",
            publishedAt: "2026-11-19T11:00:00Z",
          },
          // 3-5. Three exact/near-duplicate syndications of the Reuters wire
          {
            url: "https://www.reuters.com/markets/commodities/gold-falls-central-bank-demand-slows-2026-11-19?utm_source=twitter&utm_medium=social",
            title: "Gold slides 3.2% as central bank buying slowed sharply in October",
            text: "Spot gold fell 3.2% as World Gold Council data showed central bank buying slowed sharply in October while the US dollar gained 1.4%.",
            publishedAt: "2026-11-19T11:05:00Z",
          },
          {
            url: "https://www.apnews.com/markets/gold-slides-central-bank-demand-slows-copy",
            title: "Gold slides 3.2% as central bank buying slowed sharply in October",
            text: "Spot gold fell 3.2% as World Gold Council data showed central bank buying slowed sharply in October while the US dollar gained 1.4% in active trade.",
            publishedAt: "2026-11-19T11:20:00Z",
          },
          {
            url: "https://www.wsj.com/livecoverage/gold-slides-syndicated-wire",
            title: "Gold slides 3.2% as central bank buying slowed sharply in October",
            text: "Spot gold fell 3.2% as World Gold Council data showed central bank buying slowed sharply in October while the US dollar gained 1.4%.",
            publishedAt: "2026-11-19T11:30:00Z",
          },
          // 6. Conflicting post-hoc reputable article claiming gold demand surged
          {
            url: "https://www.ft.com/content/gold-etf-demand-surged-november-2026",
            title: "Gold physical demand surged across Asian sovereign desks in November",
            text: "Gold physical demand surged 14% across Asian sovereign desks despite higher real yields, analysts told the Financial Times.",
            publishedAt: "2026-11-22T09:00:00Z",
          },
          // 7-10. Four unverified noise/rumor/blog domains
          {
            url: "https://cryptogoldmoon.blogspot.com/gold-crash-secret",
            title: "BREAKING: Secret bullion bank crash exposed!!",
            text: "Unverified rumor claiming gold will drop 50% overnight.",
            publishedAt: "2026-11-19T15:00:00Z",
          },
          {
            url: "https://randomfinfluencer.substack.com/p/buy-gold-now",
            title: "Why I am putting 100% into leveraged gold calls",
            text: "Pure opinion blog with zero primary sources.",
            publishedAt: "2026-11-19T16:00:00Z",
          },
          {
            url: "https://clickbaitmarkets.xyz/gold-panic",
            title: "Gold panic hits retail traders",
            text: "Anonymous forum chatter.",
            publishedAt: "2026-11-19T17:00:00Z",
          },
          {
            url: "https://rumorwire.io/fed-emergency-cut",
            title: "Rumor: Emergency Fed rate cut tomorrow?",
            text: "Unsourced social media speculation.",
            publishedAt: "2026-11-19T18:00:00Z",
          },
        ],
      });

      expect(report.noiseDomainsRejected).toBe(4);
      expect(report.syndicatedDuplicatesCollapsed).toBe(3);
      expect(report.keptLineageCount).toBe(3);
      expect(
        report.lineages.every((l) => l.authority !== "unverified_noise")
      ).toBe(true);
      // Primary official pre-move release must rank #1
      expect(report.lineages[0].authority).toBe("primary_official");
      expect(report.lineages[0].temporalRelation).toBe("pre_move_catalyst");
      // Audit trail retains every single rejected record
      expect(report.auditTrailRejected).toHaveLength(7);
      // Conflicting directional claims on gold demand are explicitly surfaced
      expect(report.conflicts.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("4. Historical Market Regime Econometric Benchmarks", () => {
    const econ = new EconometricsService();

    it("detects a 1-day leading macro carry unwind (USDJPY -> BTC) with Granger F-test and Out-of-Sample validation", () => {
      const rand = mulberry32(42);
      const n = 90;
      const usdjpy: number[] = [];
      const btc: number[] = [0];

      for (let t = 0; t < n; t++) {
        usdjpy.push((rand() - 0.5) * 2.4);
      }
      for (let t = 1; t < n; t++) {
        const noise = (rand() - 0.5) * 0.6;
        btc.push(0.85 * usdjpy[t - 1] + 0.1 * btc[t - 1] + noise);
      }

      const granger = econ.grangerTest(usdjpy, btc, 3);
      expect(granger.predictiveSignal).toBe(true);
      expect(granger.bestLag).toBe(1);
      expect(granger.pValue).toBeLessThan(0.05);

      // Lag-aligned out-of-sample check (USDJPY[t-1] predicting BTC[t])
      const oos = econ.validateOutOfSample(usdjpy.slice(0, -1), btc.slice(1));
      expect(oos.signConsistent).toBe(true);
      expect(oos.passedValidation).toBe(true);
      expect(oos.outOfSampleR2).toBeGreaterThan(0.3);
    });

    it("eliminates spurious co-movement between unrelated equities sharing a common SPY market factor via partial correlation", () => {
      const rand = mulberry32(1337);
      const n = 80;
      const spy: number[] = [];
      const stockA: number[] = [];
      const stockB: number[] = [];

      for (let t = 0; t < n; t++) {
        const mkt = (rand() - 0.5) * 3.0;
        spy.push(mkt);
        stockA.push(1.2 * mkt + (rand() - 0.5) * 0.7);
        stockB.push(1.1 * mkt + (rand() - 0.5) * 0.7);
      }

      const rawSpearman = econ.spearmanCorrelation(stockA, stockB);
      const partialControllingSpy = econ.partialCorrelation(stockA, stockB, spy);

      expect(rawSpearman).toBeGreaterThan(0.75);
      expect(Math.abs(partialControllingSpy)).toBeLessThan(0.25);
    });

    it("isolates idiosyncratic export-restriction shock via Market-Model Event Study (AR_t and CAR)", () => {
      const rand = mulberry32(99);
      const spy: number[] = [];
      const nvda: number[] = [];
      const eventIndex = 35;

      for (let t = 0; t < 42; t++) {
        const mkt = (rand() - 0.5) * 1.6;
        spy.push(mkt);
        const baseRet = 1.6 * mkt + (rand() - 0.5) * 0.4;
        // Inject idiosyncratic -11.5% export restriction shock on event day
        nvda.push(t === eventIndex ? baseRet - 11.5 : baseRet);
      }

      const study = econ.eventStudy({
        assetReturnsPct: nvda,
        benchmarkReturnsPct: spy,
        eventIndex,
        preWindowDays: 1,
        postWindowDays: 2,
      });

      expect(study.eventDayAbnormalReturnPct).toBeLessThan(-8);
      expect(study.cumulativeAbnormalReturnPct).toBeLessThan(-8);
      expect(study.statisticallyAbnormal).toBe(true);
    });
  });

  describe("5. Data Freshness & Accounting Sanity Guardrails", () => {
    const guard = new DataQualityGuardService();

    it("flags stale SEC filings (>460 days), impossible net margins, and negative revenue", () => {
      const badFundamentals: CompanyFundamentals = {
        ticker: "BADCO",
        cik: "0000000001",
        entityName: "BadCo Inc.",
        provider: "SEC EDGAR",
        sourceUrl: "https://data.sec.gov/api/xbrl/companyfacts/CIK0000000001.json",
        asOfFilingDate: "2023-01-15",
        latestAnnualRevenueUsd: -500000,
        priorAnnualRevenueUsd: 1000000,
        revenueYoYGrowthPct: -150,
        latestAnnualNetIncomeUsd: 2230550,
        netProfitMarginPct: 446.11,
        operatingCashFlowUsd: 100000,
        cashAndEquivalentsUsd: -50,
        longTermDebtUsd: 100000,
        debtToCashRatio: null,
        dilutedEps: 1.2,
      };

      const warnings = guard.checkFundamentals(badFundamentals);
      expect(warnings.some((w) => w.startsWith("STALE_FILING:"))).toBe(true);
      expect(warnings.some((w) => w.startsWith("SANITY_MARGIN:"))).toBe(true);
      expect(warnings.some((w) => w.startsWith("SANITY_REVENUE:"))).toBe(true);
      expect(warnings.some((w) => w.startsWith("SANITY_CASH:"))).toBe(true);
    });

    it("flags FRED macro date lag vs. live market prices and catches unadjusted single-day equity splits", () => {
      const payloadWarnings = guard.inspectToolPayloads([
        {
          toolName: "fetch_market_price_window",
          output: {
            resolvedSymbol: "GLD",
            windowEnd: "2026-11-27",
          },
        },
        {
          toolName: "fetch_macro_drivers",
          output: {
            drivers: [
              {
                seriesId: "DFII10",
                label: "10Y TIPS Real Yield",
                windowEnd: "2026-11-20",
              },
            ],
          },
        },
      ]);
      expect(payloadWarnings.some((w) => w.startsWith("DATA_LAG:"))).toBe(true);

      const splitWindow: MarketMoveWindow = {
        requestedSymbol: "NVDA",
        resolvedSymbol: "NVDA",
        provider: "Yahoo Finance",
        currency: "USD",
        lookbackDays: 7,
        windowStart: "2026-11-20",
        windowEnd: "2026-11-26",
        startClose: 1000,
        endClose: 105,
        returnPct: -89.5,
        peakHigh: 1010,
        peakDate: "2026-11-20",
        troughLow: 100,
        troughDate: "2026-11-24",
        peakToTroughPct: -90.1,
        latestVolume: 1000000,
        averageVolume: 900000,
        volumeZScore: 0.4,
        bars: [
          { date: "2026-11-20", open: 1000, high: 1010, low: 990, close: 1000, volume: 900000 },
          { date: "2026-11-21", open: 1000, high: 1005, low: 995, close: 1002, volume: 910000 },
          { date: "2026-11-22", open: 1002, high: 1004, low: 998, close: 1001, volume: 890000 },
          { date: "2026-11-23", open: 1001, high: 1005, low: 999, close: 1004, volume: 920000 },
          { date: "2026-11-24", open: 101, high: 106, low: 100, close: 105, volume: 1000000 },
        ],
      };

      const priceWarnings = guard.checkPriceWindow(splitWindow);
      expect(priceWarnings.some((w) => w.startsWith("EXTREME_TICK:"))).toBe(true);
    });
  });

  describe("6. Entity-Anchored Dedup, Hidden ETF Look-Through & Portfolio Stress Benchmarks", () => {
    it("prevents cross-company earnings templates from merging via entity fingerprinting", () => {
      const auditService = new EvidenceAuditService();
      const report = auditService.audit({
        query: "quarterly earnings beat revenue guidance",
        items: [
          {
            url: "https://www.reuters.com/tech/aapl-q4-earnings",
            title: "Apple beats quarterly earnings expectations as services revenue rises strongly",
            text: "Apple beat quarterly earnings expectations as services revenue rose strongly across key regions.",
            publishedAt: "2026-11-26T21:00:00Z",
          },
          {
            url: "https://www.reuters.com/tech/msft-q4-earnings",
            title: "Microsoft beats quarterly earnings expectations as services revenue rises strongly",
            text: "Microsoft beat quarterly earnings expectations as services revenue rose strongly across key regions.",
            publishedAt: "2026-11-26T21:05:00Z",
          },
        ],
      });
      expect(report.keptLineageCount).toBe(2);
    });

    it("uncovers hidden ETF look-through cap breach for Elena Vance and flags 6-month income stop breach", () => {
      const elena = loadRealInvestorProfile("elena-vance");
      const suitability = new SuitabilityService();
      const cashFlow = suitability.computeCashFlow(elena);

      const lt = new LookThroughExposureService().analyze(elena, cashFlow);
      expect(lt.hiddenConcentrationAlerts.some((a) => a.includes("HIDDEN_CAP_BREACH"))).toBe(true);

      const risk = new PortfolioRiskService().analyzePortfolioRisk({
        profile: elena,
        cashFlow,
        datedReturnsBySymbol: {},
      });
      const incomeStop = risk.stressScenarios.find((s) => s.name.includes("Income Stop"));
      expect(incomeStop?.breachesRunwayFloor).toBe(true);
    });
  });

  describe("7. 5-Gate Sequential Decision Engine & Constrained Risk-Budget Position Sizing", () => {
    const engine = new DecisionScoringService(new SuitabilityService());
    const david = loadRealInvestorProfile("david-chen");
    const elena = loadRealInvestorProfile("elena-vance");

    it("blocks actionable Buy when Gate 1 (Data Quality) fails even on a 92/100 research score", () => {
      const card = engine.evaluate({
        profile: david,
        symbol: "GLD",
        assetClass: "Commodities",
        proposedAmountUsd: 25000,
        factorScores: { fundamentals: 90, valuation: 92, quality: 94 },
        dataQualityWarnings: ["STALE_FILING: Filing is 512 days old"],
      });

      expect(card.gates).toHaveLength(5);
      expect(card.gates[0].status).toBe("fail");
      expect(card.finalDecision).toBe("No Action");
      expect(card.positionSizing.maxSafeAmountUsd).toBe(0);
      expect(card.positionSizing.entryStrategy).toBe("do_not_enter");
    });

    it("flags Gate 5 expensive valuation as Hold/Monitor and recommends staged tranches on high-volatility entries", () => {
      const expensive = engine.evaluate({
        profile: david,
        symbol: "GLD",
        assetClass: "Commodities",
        proposedAmountUsd: 30000,
        factorScores: { fundamentals: 90, quality: 92, valuation: 35, risk_adjusted: 80 },
      });
      expect(expensive.gates[4].status).toBe("caution");
      expect(expensive.finalDecision).toBe("Hold / Monitor");

      const volatile = engine.evaluate({
        profile: david,
        symbol: "GLD",
        assetClass: "Commodities",
        proposedAmountUsd: 35000,
        estimatedDownsideLossPct: 28,
        factorScores: { fundamentals: 82, valuation: 78, quality: 85, momentum: 45 },
      });
      expect(volatile.finalDecision).toBe("Consider");
      expect(volatile.positionSizing.entryStrategy).toBe("staged_tranches");
      expect(volatile.positionSizing.recommendedTranches).toBe(3);
      expect(volatile.positionSizing.maxSafeAmountUsd).toBeLessThanOrEqual(
        volatile.positionSizing.cashRunwayHeadroomUsd
      );
    });

    it("blocks Gate 4 via hidden ETF look-through overlap for Elena Vance on NVDA", () => {
      const card = engine.evaluate({
        profile: elena,
        symbol: "NVDA",
        assetClass: "Single Stock",
        proposedAmountUsd: 10000,
        factorScores: { fundamentals: 95, valuation: 70, quality: 96, momentum: 80 },
      });
      expect(card.gates[3].status).toBe("fail");
      expect(card.projectedLookThroughWeightPct).toBeGreaterThan(28);
      expect(card.finalDecision).toBe("No Action");
      expect(card.positionSizing.maxSafeAmountUsd).toBe(0);
    });
  });

  describe("8. Paper-Ledger Execution, Layer 9 Wash-Sale & Live Mark-to-Market Benchmarks", () => {
    const paper = new PaperExecutionService();
    const engine = new DecisionScoringService(new SuitabilityService());
    const mtm = new MarkToMarketService();

    it("chains a paper-executed loss sale directly into a 30-day IRS wash-sale caution on re-entry", () => {
      const david = loadRealInvestorProfile("david-chen");
      const gld = david.portfolio.holdings.find((h) => h.symbol === "GLD")!;
      gld.costBasisUsd = 480000; // Underwater lot

      const sold = paper.applyExecution(david, {
        kind: "sell",
        symbol: "GLD",
        amountUsd: 43000,
      });
      expect(sold.executed).toBe(true);
      expect(sold.updatedProfile.taxProfile?.recentLossSales).toHaveLength(1);

      const rebuy = engine.evaluate({
        profile: sold.updatedProfile,
        symbol: "GLD",
        action: "buy",
        proposedAmountUsd: 25000,
        factorScores: { fundamentals: 82, valuation: 76, quality: 84, portfolio_fit: 80 },
      });
      expect(rebuy.taxAndCostImpact?.washSaleWarning).toMatch(/30-day wash-sale/i);
      expect(rebuy.gates[4].status).toBe("caution");
    });

    it("propagates live mark-to-market share valuation into real-time ETF look-through breach checks", () => {
      const elena = loadRealInvestorProfile("elena-vance");
      const liveMtm = mtm.compute({
        profile: elena,
        liveWindows: {
          NVDA: {
            requestedSymbol: "NVDA",
            resolvedSymbol: "NVDA",
            provider: "yahoo",
            currency: "USD",
            lookbackDays: 30,
            windowStart: "2026-10-27",
            windowEnd: "2026-11-27",
            startClose: 135,
            endClose: 165,
            returnPct: 22.2,
            peakHigh: 168,
            peakDate: "2026-11-26",
            troughLow: 130,
            troughDate: "2026-11-01",
            peakToTroughPct: -4,
            latestVolume: 1000,
            averageVolume: 1000,
            volumeZScore: 0,
            bars: [],
          },
        },
      });
      expect(liveMtm.liveQuotedCount).toBe(1);
      expect(liveMtm.liveTotalUsd).toBeGreaterThan(elena.portfolio.totalValue);
      const lt = new LookThroughExposureService().analyze(
        liveMtm.liveProfile,
        new SuitabilityService().computeCashFlow(liveMtm.liveProfile)
      );
      const nvdaExposure = lt.issuerExposures.find((x) => x.symbol === "NVDA");
      expect(nvdaExposure?.breachesSingleStockCap).toBe(true);
      expect(nvdaExposure?.totalWeightPct).toBeGreaterThan(30);
    });
  });
});
