import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorContext, InvestorProfile } from "@/core/domain/investor";
import type { ResearchDecision } from "@/core/domain/knowledge-loop";
import type { RawFeedArticle } from "@/core/domain/market";
import { ClaimAnalyzerService } from "@/core/services/claim-analyzer.service";
import { DataQualityGuardService } from "@/core/services/data-quality-guard.service";
import { DecisionScoringService } from "@/core/services/decision-scoring.service";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";
import { KnowledgeLoopService } from "@/core/services/knowledge-loop.service";
import { LookThroughExposureService } from "@/core/services/lookthrough-exposure.service";
import { OutputVerificationService } from "@/core/services/output-verification.service";
import { PortfolioRiskService } from "@/core/services/portfolio-risk.service";
import { SuitabilityService } from "@/core/services/suitability.service";
import { TaxCostService } from "@/core/services/tax-cost.service";
import { UniverseScreenerService } from "@/core/services/universe-screener.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

function build150ArticleLabelledDataset(): {
  articles: RawFeedArticle[];
  expectedDistinctNonNoiseEvents: number;
  expectedNoiseCount: number;
  expectedDuplicateCount: number;
} {
  const articles: RawFeedArticle[] = [];

  // 1. 25 distinct primary official global releases (Fed, SEC, BLS, RBI, SEBI, ECB, LBMA, OPEC)
  const officialSpecs: Array<[string, string, string, string]> = [
    ["federalreserve.gov", "FOMC maintains target range and reviews balance sheet runoff pace", "2026-11-18T14:00:00Z", "real yields and federal funds rate"],
    ["sec.gov", "SEC adopts updated Form N-PORT monthly portfolio reporting timeline", "2026-11-17T15:00:00Z", "ETF holdings disclosure filing"],
    ["bls.gov", "CPI core inflation rose 0.3% month over month in October release", "2026-11-14T13:30:00Z", "core consumer prices rose 0.3%"],
    ["treasury.gov", "US Treasury announces quarterly refunding auction sizes for 10-year notes", "2026-11-12T13:00:00Z", "treasury supply issuance"],
    ["rbi.org.in", "Reserve Bank of India keeps repo rate steady at 6.50% citing food inflation", "2026-11-10T06:00:00Z", "RBI monetary policy committee repo rate"],
    ["sebi.gov.in", "SEBI revises mutual fund stress-test disclosure rules for mid-cap schemes", "2026-11-11T09:00:00Z", "SEBI liquidity stress testing"],
    ["ecb.europa.eu", "ECB Governing Council evaluates euro-area wage growth deceleration", "2026-11-13T12:15:00Z", "European Central Bank deposit rate"],
    ["bankofengland.co.uk", "Bank of England MPC minutes note UK services inflation persistence", "2026-11-15T11:00:00Z", "UK gilt yields and services CPI"],
    ["boj.or.jp", "Bank of Japan reviews yen volatility and JGB yield curve normalization", "2026-11-16T03:00:00Z", "BOJ USDJPY carry unwind"],
    ["lbma.org.uk", "LBMA London gold vault holdings decline 1.8% in October warehouse report", "2026-11-16T10:00:00Z", "physical bullion vault inventory"],
    ["gold.org", "World Gold Council reports central bank net gold demand fell 8% in Q3", "2026-11-14T08:00:00Z", "central bank bullion purchases"],
    ["opec.org", "OPEC+ extends voluntary crude oil production adjustments through Q1", "2026-11-15T16:00:00Z", "Brent and WTI crude oil supply"],
    ["cftc.gov", "CFTC Commitments of Traders shows managed money cut COMEX gold longs by 14%", "2026-11-15T20:30:00Z", "futures positioning liquidation"],
    ["cmegroup.com", "CME Group raises COMEX gold and silver futures initial margin requirements", "2026-11-17T21:00:00Z", "margin call deleveraging in bullion"],
    ["eia.gov", "EIA weekly petroleum status shows US crude inventories rose 2.4 million barrels", "2026-11-18T15:30:00Z", "domestic crude inventory build"],
    ["imf.org", "IMF Global Financial Stability Report flags private credit spread compression", "2026-11-11T14:00:00Z", "high-yield credit spreads"],
    ["bis.org", "BIS quarterly review analyzes cross-border dollar funding squeeze", "2026-11-12T10:00:00Z", "broad US dollar index liquidity"],
    ["bea.gov", "BEA reports US core PCE price index rose 2.8% year over year", "2026-11-13T13:30:00Z", "personal consumption expenditures"],
    ["esma.europa.eu", "ESMA publishes MiCA crypto custody resilience guidelines for European venues", "2026-11-16T11:00:00Z", "digital asset custody compliance"],
    ["nseindia.com", "NSE India introduces revised index derivatives lot sizing schedule", "2026-11-14T11:00:00Z", "Indian equity index volume"],
    ["bseindia.com", "BSE releases quarterly corporate governance filing compliance report", "2026-11-15T10:00:00Z", "Indian corporate filings"],
    ["fred.stlouisfed.org", "St Louis Fed publishes updated 10-year TIPS real yield series DFII10", "2026-11-18T17:00:00Z", "TIPS real interest rates"],
    ["coinmetrics.io", "CoinMetrics state of network reports Bitcoin spot exchange outflows rising", "2026-11-17T12:00:00Z", "Bitcoin network supply liquidity"],
    ["semianalysis.com", "SemiAnalysis details hyperscaler AI accelerator rack power constraints", "2026-11-16T16:00:00Z", "semiconductor data center capex"],
    ["morningstar.com", "Morningstar reports passive US equity index fund flows hit monthly record", "2026-11-17T14:00:00Z", "ETF index inflows and concentration"],
  ];

  officialSpecs.forEach(([domain, title, ts, body], i) => {
    articles.push({
      url: `https://${domain}/releases/item-${i + 1}`,
      title,
      text: `${title}. Official detailed note covering ${body} with audited institutional figures.`,
      publishedAt: ts,
    });
  });

  // 2. 40 syndicated duplicates (exact + near-duplicate wire reprints of the first 20 official stories across Reuters/Bloomberg/FT/WSJ)
  const wireDomains = ["reuters.com", "bloomberg.com", "ft.com", "wsj.com"];
  for (let i = 0; i < 40; i++) {
    const srcIdx = i % 20;
    const [, title, ts, body] = officialSpecs[srcIdx];
    const wire = wireDomains[i % wireDomains.length];
    const isExact = i < 20;
    articles.push({
      url: `https://www.${wire}/markets/syndicated-${i + 1}?utm_source=feed&ref=home`,
      title,
      text: isExact
        ? `${title}. Official detailed note covering ${body} with audited institutional figures.`
        : `${title}. Wire desk summary covering ${body} with audited institutional figures today.`,
      publishedAt: ts,
    });
  }

  // 3. 30 DISTINCT unlisted mid-cap companies with IDENTICAL earnings boilerplate (must yield 30 separate lineages — 0 false merges!)
  const distinctIssuers = [
    "Palantir", "Snowflake", "Datadog", "CrowdStrike", "Cloudflare",
    "Rivian", "Lucid", "Stripe", "Klarna", "Zomato",
    "Infosys", "Wipro", "Shopify", "Atlassian", "MongoDB",
    "Workday", "ServiceNow", "Arista", "Fortinet", "Okta",
    "Twilio", "Roblox", "Unity", "Affirm", "SoFi",
    "Nubank", "Grab", "MercadoLibre", "Adyen", "Wise",
  ];
  distinctIssuers.forEach((company, idx) => {
    const wire = wireDomains[idx % wireDomains.length];
    articles.push({
      url: `https://${wire}/tech/${company.toLowerCase()}-q3-results`,
      title: `${company} beats Q3 revenue expectations and raises full-year operating margin guidance`,
      text: `${company} Technologies reported quarterly revenue above consensus estimates and raised full-year operating margin guidance citing strong enterprise demand.`,
      publishedAt: "2026-11-18T21:00:00Z",
    });
  });

  // 4. 35 unverified noise / retail pump / social blog items (100% must be dropped)
  const noiseDomains = [
    "cryptomoonshot.blog",
    "reddit-rumors.xyz",
    "hotstockpicks247.io",
    "finfluencer-alerts.net",
    "pennystockguru.biz",
  ];
  for (let i = 0; i < 35; i++) {
    const d = noiseDomains[i % noiseDomains.length];
    articles.push({
      url: `https://${d}/post/urgent-alert-${i + 1}`,
      title: `URGENT 100x breakout alert #${i + 1} before tomorrow's open`,
      text: `Anonymous traders say huge secret rally coming soon on speculative call options #${i + 1}.`,
      publishedAt: "2026-11-19T02:00:00Z",
    });
  }

  // 5. 10 genuinely distinct post-hoc commentary articles written AFTER the move window + 10 distinct unique wire stories = 20 unique non-noise stories
  const postHocColumns: Array<[string, string]> = [
    [
      "Post-move review: Systematic CTA trend models forced gold liquidation after technical support broke",
      "Commodity trading advisors unwound leveraged bullion longs as momentum signals flipped negative following the Friday close, while gold bullion demand fell sharply lower.",
    ],
    [
      "Retrospective take: Retail sovereign coin dealers report buyers stepped in during the gold dip",
      "Physical coin wholesalers across Zurich and Singapore noted brisk bargain hunting despite futures volatility, as gold bullion demand surged sharply higher on retail shelves.",
    ],
    [
      "After-the-fact analysis: Options dealer gamma positioning amplified intraday swings in GLD",
      "Derivatives strategists explain how short-dated put hedging intensified the late-session slide in bullion ETFs once key strikes were breached.",
    ],
    [
      "Weekend reflection: Silver cross-margin stress spilled over into precious metals desks",
      "Prime brokerage desks highlighted collateral calls across white metals that forced multi-asset funds to trim liquid gold positions.",
    ],
    [
      "Post-mortem note: Real yield repricing above two percent challenged non-yielding bullion valuations",
      "Fixed-income economists look back at how TIPS auction tails shifted institutional duration and precious-metal opportunity costs.",
    ],
    [
      "Market recap: Shanghai Gold Exchange onshore premium compressed following margin adjustments",
      "Asia bullion traders reviewed how tighter local collateral terms cooled speculative mainland futures turnover over the week.",
    ],
    [
      "Weekly debrief: Central bank reserve managers stayed patient rather than chasing futures dips",
      "Official-sector reserve desks historically purchase on multi-week settlement windows instead of reacting to intraday futures liquidations.",
    ],
    [
      "Commentary: Mining equities lagged physical bullion on elevated diesel and sustaining cost guidance",
      "Equity analysts contrasted producer all-in sustaining cost inflation against spot metal drawdowns across senior gold miners.",
    ],
    [
      "Portfolio column: Volatility-targeting risk-parity funds trimmed commodities after VaR spike",
      "Quantitative allocation teams rebalanced exposure away from metals once realized 20-day variance crossed mandate guardrails.",
    ],
    [
      "Sunday digest: Sovereign wealth allocation shifts favored short T-bills over zero-yield metals",
      "Institutional allocators weighed four-percent cash yields against tactical precious-metal drawdowns in quarterly committee notes.",
    ],
  ];
  postHocColumns.forEach(([title, body], i) => {
    articles.push({
      url: `https://reuters.com/commentary/post-move-column-${i + 1}`,
      title,
      text: `${title}. ${body}`,
      publishedAt: "2026-11-24T12:00:00Z", // After moveEndIso 2026-11-20
    });
  });
  const uniqueTopics = [
    "Copper smelter treatment charges hit record lows in Shanghai trading",
    "Japanese life insurers trim currency hedge ratios on US Treasury bonds",
    "Taiwan export orders for AI server motherboards climb 26% year over year",
    "European natural gas storage withdrawals accelerate amid early cold snap",
    "US corporate investment-grade bond issuance slows ahead of holiday week",
    "Global container freight rates on Asia-Europe lanes stabilize after red sea rerouting",
    "Swiss gold exports to India rebound ahead of wedding season demand",
    "US regional bank commercial real estate loan loss provisions rise modestly",
    "Spot Bitcoin ETF net redemptions total $310 million across three sessions",
    "Sovereign wealth funds increase allocation to short-duration TIPS bills",
  ];
  uniqueTopics.forEach((topic, i) => {
    articles.push({
      url: `https://ft.com/content/unique-story-${i + 1}`,
      title: topic,
      text: `${topic}. Detailed institutional market report on ${topic.toLowerCase()}.`,
      publishedAt: "2026-11-17T10:00:00Z",
    });
  });

  // Total = 25 + 40 + 30 + 35 + 10 + 10 = 150 labelled articles!
  return {
    articles,
    expectedDistinctNonNoiseEvents: 25 + 30 + 10 + 10, // 75 distinct true lineages
    expectedNoiseCount: 35,
    expectedDuplicateCount: 40,
  };
}

describe("Empirical Engineering Audit Suite (Section 4 Benchmarks)", () => {
  it("Audit 1: 150-article labelled noise-removal benchmark achieves 100% noise rejection, <2% false-merge rate, and flags secondary claims contradicting primary data", () => {
    const dataset = build150ArticleLabelledDataset();
    expect(dataset.articles).toHaveLength(150);

    const auditor = new EvidenceAuditService();
    const report = auditor.audit({
      items: dataset.articles,
      query: "gold bullion real yields credit spreads",
      moveStartIso: "2026-11-18T18:00:00Z",
      moveEndIso: "2026-11-20T23:59:59Z",
      dropUnverifiedNoise: true,
      corroboratedEntities: ["GOLD", "US_RATES"],
    });

    // 1. 100% noise rejection
    expect(report.noiseDomainsRejected).toBe(dataset.expectedNoiseCount);
    expect(report.lineages.every((l) => l.authority !== "unverified_noise")).toBe(true);

    // 2. Syndicated duplicates collapsed accurately (exact + near-dup)
    expect(report.syndicatedDuplicatesCollapsed).toBe(dataset.expectedDuplicateCount);

    // 3. ZERO false merges across the 30 distinct unlisted companies with identical earnings boilerplate!
    const unlistedIssuerLineages = report.lineages.filter((l) =>
      l.canonicalUrl.includes("-q3-results")
    );
    expect(unlistedIssuerLineages).toHaveLength(30);
    const keptCount = report.keptLineageCount;
    const falseMerges = Math.max(0, dataset.expectedDistinctNonNoiseEvents - keptCount);
    const falseMergeRatePct = (falseMerges / dataset.expectedDistinctNonNoiseEvents) * 100;
    expect(falseMergeRatePct).toBeLessThan(2);
    expect(keptCount).toBe(dataset.expectedDistinctNonNoiseEvents);

    // 4. Honest causality discipline: uncorroborated pre-move articles are marked `pre_move_candidate`, post-hoc are `post_hoc_commentary`
    const postHocCount = report.lineages.filter(
      (l) => l.causalityStatus === "post_hoc_commentary"
    ).length;
    expect(postHocCount).toBeGreaterThanOrEqual(10);
    const candidateCount = report.lineages.filter(
      (l) => l.causalityStatus === "pre_move_candidate"
    ).length;
    expect(candidateCount).toBeGreaterThan(0);

    // 5. Conflicting claims on gold bullion are caught
    expect(report.conflicts.length).toBeGreaterThanOrEqual(1);

    // 6. Primary-data claim cross-checking catches a reputable secondary article quoting a wrong figure!
    const claimAnalyzer = new ClaimAnalyzerService();
    const checked = claimAnalyzer.verifyClaimsAgainstPrimaryData(
      [
        {
          claimId: "c_wrong",
          lineageId: "lin_sec",
          sourceUrl: "https://reuters.com/gold-wrong",
          authority: "reputable_secondary",
          temporalRelation: "concurrent_window",
          subject: "gold_bullion",
          direction: "down",
          claimType: "empirical_data",
          statement: "Gold bullion plunged -28.5% over the past 30 days.",
          extractedNumbers: ["-28.5%"],
        },
      ],
      [
        {
          subject: "gold_bullion",
          metricLabel: "GLD 30D return",
          value: -10.98,
          unit: "percent",
          source: "Yahoo Finance Chart API",
        },
      ]
    );
    expect(checked[0].status).toBe("contradicts_primary_data");
  });

  it("Audit 2: context-bound numerical verifier catches cross-asset misattribution (e.g. claiming GLD fell -14.06% when -14.06% belongs strictly to NVDA)", () => {
    const david = loadProfile("david-chen");
    const suitability = new SuitabilityService();
    const ctx: InvestorContext = {
      profile: david,
      cashFlow: suitability.computeCashFlow(david),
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
    const verifier = new OutputVerificationService();
    const toolOutputs = [
      {
        toolName: "fetch_market_price_window",
        output: { requestedSymbol: "NVDA", returnPct: -14.06, currency: "USD" },
      },
      {
        toolName: "fetch_market_price_window",
        output: { requestedSymbol: "GLD", returnPct: -10.98, currency: "USD" },
      },
    ];

    // Misattributed sentence: assigns NVDA's -14.06% to GLD
    const badReceipt = verifier.verify({
      responseText: "GLD fell -14.06% over the 30-day window.",
      userPrompt: "How did GLD and NVDA perform?",
      investorContext: ctx,
      toolOutputs,
    });
    expect(badReceipt.unverifiedClaims).toHaveLength(1);
    expect(badReceipt.unverifiedClaims[0].reason).toMatch(/Context mismatch.*NVDA.*GLD/i);

    // Correctly attributed sentence passes 100%
    const goodReceipt = verifier.verify({
      responseText: "NVDA fell -14.06% while GLD declined -10.98%.",
      userPrompt: "How did GLD and NVDA perform?",
      investorContext: ctx,
      toolOutputs,
    });
    expect(goodReceipt.status).toBe("verified");
    expect(goodReceipt.unverifiedClaims).toHaveLength(0);

    // Live-audit regression guard: dimensionless factorScore (60) must NEVER verify $60,
    // and raw expenseRatioBps (19 bps = 0.19%) must NEVER verify 19%!
    const unitMismatchReceipt = verifier.verify({
      responseText: "The fee is $60 and the allocation returned 19%.",
      userPrompt: "Check fee and return",
      investorContext: ctx,
      toolOutputs: [
        {
          toolName: "score_investment_decision",
          output: {
            factorScores: { event: 60 },
            taxAndCostImpact: { expenseRatioBps: 19 },
          },
        },
      ],
    });
    expect(unitMismatchReceipt.unverifiedClaims.map((c) => c.rawText)).toEqual(
      expect.arrayContaining(["$60", "19%"])
    );

    // Live Cloud Run regression guard 1: run_quant_attribution factorId DTWEXBGS matches DXY/USD
    // with ZERO false "Context mismatch" against targetSymbol GLD!
    const dxyReceipt = verifier.verify({
      responseText:
        "GLD dropped by 10.62% over 30 days. The rise in DXY (+1.67%) provided a -2.2% headwind.",
      userPrompt: "Why did GLD drop?",
      investorContext: ctx,
      toolOutputs: [
        {
          toolName: "fetch_market_price_window",
          output: { requestedSymbol: "GLD", returnPct: -10.62, currency: "USD" },
        },
        {
          toolName: "discover_cross_asset_drivers",
          output: { targetSymbol: "GLD", directDrivers: [{ symbol: "DXY", windowReturnPct: 1.67 }] },
        },
        {
          toolName: "run_quant_attribution",
          output: {
            targetSymbol: "GLD",
            factors: [
              {
                factorId: "DTWEXBGS",
                label: "Nominal Broad US Dollar Index",
                factorMoveOverWindow: 1.67,
                explainedReturnPct: -2.24,
              },
            ],
          },
        },
      ],
    });
    expect(dxyReceipt.status).toBe("verified");
    expect(dxyReceipt.unverifiedClaims).toHaveLength(0);

    // Live Cloud Run regression guard 2: negative Nasdaq return (-11.2%) must NEVER verify
    // an unrelated positive portfolio weight ("allocation is approximately 11.2%"), whereas
    // evaluateMarketImpact().postImpactWeightPct verifies cleanly!
    const signFlipReceipt = verifier.verify({
      responseText: "Your current allocation weight is approximately 11.2%.",
      userPrompt: "Check gold weight",
      investorContext: ctx,
      toolOutputs: [
        {
          toolName: "discover_cross_asset_drivers",
          output: { targetSymbol: "GLD", indirectDrivers: [{ symbol: "QQQ", windowReturnPct: -11.2 }] },
        },
      ],
    });
    expect(signFlipReceipt.unverifiedClaims.map((c) => c.rawText)).toContain("11.2%");

    // Live Cloud Run regression guard 3: evaluateMarketImpact returns deterministic postImpactWeightPct
    const impact = suitability.evaluateMarketImpact(david, { symbol: "GLD", movePct: -10.62 });
    expect(impact.postImpactWeightPct).toBeCloseTo(11.29, 1);

    // Live Cloud Run regression guard 4: publisherDomain scores authority while keeping real clickable URL,
    // and VisualBriefService excludes zero-BM25 unrelated Fed releases from chart pins!
    const auditSvc = new EvidenceAuditService();
    const wireReport = auditSvc.audit({
      items: [
        {
          url: "https://news.google.com/rss/articles/real-reuters-gold-link",
          publisherDomain: "reuters.com",
          title: "Gold drifts lower as Fed rate-hike fears loom",
          text: "Gold bullion fell on Fed rate expectations.",
          publishedAt: "2026-11-25T10:00:00Z",
        },
      ],
      query: "gold fed rate",
      dropUnverifiedNoise: true,
    });
    expect(wireReport.keptLineageCount).toBe(1);
    expect(wireReport.lineages[0].authority).toBe("reputable_secondary");
    expect(wireReport.lineages[0].canonicalUrl).toBe(
      "https://news.google.com/rss/articles/real-reuters-gold-link"
    );

    const visualSvc = new VisualBriefService();
    const brief = visualSvc.extract({
      investorContext: ctx,
      toolOutputs: [
        {
          toolName: "fetch_market_price_window",
          output: {
            resolvedSymbol: "GLD",
            windowStart: "2026-11-20",
            windowEnd: "2026-11-26",
            returnPct: -5,
            peakToTroughPct: -6,
            recentBars: [
              { date: "2026-11-20", close: 350 },
              { date: "2026-11-22", close: 345 },
              { date: "2026-11-24", close: 340 },
              { date: "2026-11-26", close: 332 },
            ],
          },
        },
        {
          toolName: "fetch_primary_evidence",
          output: {
            lineages: [
              {
                authority: "primary_official",
                publishedAt: "2026-11-25T10:00:00Z",
                title: "Agencies announce dollar thresholds for truth in lending consumer leasing",
                canonicalUrl: "https://federalreserve.gov/leasing",
                bm25Score: 0,
              },
              {
                authority: "reputable_secondary",
                publishedAt: "2026-11-24T10:00:00Z",
                title: "Gold drifts lower as Fed rate-hike fears loom",
                canonicalUrl: "https://reuters.com/gold",
                bm25Score: 1,
              },
            ],
          },
        },
      ],
    });
    expect(brief?.priceChart?.catalysts.map((c) => c.title)).toEqual([
      "Gold drifts lower as Fed rate-hike fears loom",
    ]);
  });

  it("Audit 3: multi-profile 5-gate, multi-jurisdiction tax (US/IN/UK/SG), opportunity-cost debt check, look-through completeness & universe screener", () => {
    const taxSvc = new TaxCostService();
    const engine = new DecisionScoringService();
    const screener = new UniverseScreenerService();
    const ltSvc = new LookThroughExposureService();
    const riskSvc = new PortfolioRiskService();
    const guard = new DataQualityGuardService();

    // 1. India investor with 14% personal loan, 30% VDA crypto tax, NO US 30-day wash-sale rule
    const indiaProfile: InvestorProfile = {
      ...loadProfile("elena-vance"),
      investorId: "inv_rohan_in",
      slug: "rohan-in",
      displayName: "Rohan Mehta",
      jurisdiction: "IN",
      asOf: "2026-11-27",
      liabilities: [
        { name: "Unsecured Credit Line", balance: 35000, aprPct: 14.5, monthlyPayment: 1200 },
      ],
      taxProfile: {
        filingJurisdiction: "IN",
        shortTermCapGainsPct: 20,
        longTermCapGainsPct: 12.5,
        recentLossSales: [{ symbol: "QQQM", soldAt: "2026-11-20", lossUsd: 4000 }],
      },
    };
    const inRebuy = taxSvc.evaluateTradeCosts({
      profile: indiaProfile,
      symbol: "QQQM",
      action: "buy",
      amountUsd: 10000,
    });
    expect(inRebuy.jurisdiction).toBe("IN");
    expect(inRebuy.washSaleRuleApplicable).toBe(false);
    expect(inRebuy.washSaleWarning).toBeNull(); // Must NOT falsely apply US IRS 30-day wash-sale to India!

    const inCryptoSell = taxSvc.evaluateTradeCosts({
      profile: indiaProfile,
      symbol: "BTC",
      action: "sell",
      amountUsd: 20000,
    });
    expect(inCryptoSell.applicableTaxRatePct).toBe(30); // India 30% VDA crypto tax

    // Opportunity-cost comparator flags paying down 14.5% APR debt ahead of risky equity
    const inCard = engine.evaluate({
      profile: indiaProfile,
      symbol: "AAPL",
      assetClass: "Single Stock",
      proposedAmountUsd: 15000,
      factorScores: { fundamentals: 72, valuation: 62, quality: 78, momentum: 65 },
    });
    expect(
      inCard.opportunityCostAlternatives?.some(
        (a) => a.category === "debt_paydown" && a.beatsProposedTrade
      )
    ).toBe(true);
    expect(inCard.preferredAlternativeSummary).toMatch(/14\.5% APR/);

    // 2. Singapore investor: 0% capital gains tax
    const sgProfile: InvestorProfile = {
      ...loadProfile("elena-vance"),
      jurisdiction: "SG",
      taxProfile: {
        filingJurisdiction: "SG",
        shortTermCapGainsPct: 0,
        longTermCapGainsPct: 0,
        recentLossSales: [],
      },
    };
    const sgSell = taxSvc.evaluateTradeCosts({
      profile: sgProfile,
      symbol: "NVDA",
      action: "sell",
      amountUsd: 50000,
    });
    expect(sgSell.holdingPeriodStatus).toBe("exempt");
    expect(sgSell.estimatedTaxDragUsd).toBe(0);

    // 3. UK investor: HMRC 30-day bed-and-breakfasting rule triggers
    const ukProfile: InvestorProfile = {
      ...loadProfile("david-chen"),
      jurisdiction: "UK",
      taxProfile: {
        filingJurisdiction: "UK",
        shortTermCapGainsPct: 24,
        longTermCapGainsPct: 24,
        recentLossSales: [{ symbol: "GLD", soldAt: "2026-11-20", lossUsd: 3200 }],
      },
    };
    const ukBuy = taxSvc.evaluateTradeCosts({
      profile: ukProfile,
      symbol: "GLD",
      action: "buy",
      amountUsd: 15000,
    });
    expect(ukBuy.washSaleRuleApplicable).toBe(true);
    expect(ukBuy.washSaleWarning).toMatch(/bed-and-breakfasting/i);

    // 4. Stale profile provenance check (> 90 days)
    const staleProfile: InvestorProfile = { ...loadProfile("david-chen"), asOf: "2025-01-01" };
    const staleWarns = guard.checkProfileFreshness(staleProfile, "2026-11-27");
    expect(staleWarns.some((w) => w.startsWith("PROFILE_STALE"))).toBe(true);

    // 5. Look-through discloses exact mapped completeness % + asOfDate for ETFs & mutual funds
    const elena = loadProfile("elena-vance");
    const lt = ltSvc.analyze(elena, new SuitabilityService().computeCashFlow(elena));
    const qqqmCov = lt.fundCoverage.find((f) => f.symbol === "QQQM");
    expect(qqqmCov?.mappedWeightPct).toBeCloseTo(47.9, 1);
    expect(qqqmCov?.unmappedRemainderPct).toBeCloseTo(52.1, 1);
    expect(qqqmCov?.asOfDate).toBeTruthy();

    // 6. Universe screener excludes crypto & high-vol stocks for David Chen and surfaces suitable Treasuries/TIPS/dividend ETFs
    const david = loadProfile("david-chen");
    const screen = screener.screen({ profile: david });
    expect(screen.topCandidates.every((c) => c.assetClass !== "Digital Assets")).toBe(true);
    expect(screen.excludedSummary.some((e) => e.symbol === "BTC")).toBe(true);
    expect(screen.topCandidates.length).toBeGreaterThanOrEqual(4);

    // 7. Risk engine attaches explicit tail-risk & assumption caveats
    const risk = riskSvc.analyzePortfolioRisk({
      profile: david,
      cashFlow: new SuitabilityService().computeCashFlow(david),
      datedReturnsBySymbol: {},
    });
    expect(risk.modelAssumptionsAndLimitations.length).toBeGreaterThanOrEqual(3);

    // 7. Live-audit regression guard: buying $15k GLD when Elena already holds $70k IAU
    // MUST aggregate the full commodities sleeve (9.88%, NOT 1.74%), expose $47k post-trade cash,
    // and flag Elena's active NVDA look-through breach in preferredAlternativeSummary.
    const elenaGld = engine.evaluate({
      profile: elena,
      symbol: "GLD",
      proposedAmountUsd: 15_000,
      factorScores: { fundamentals: 75, valuation: 68, portfolio_fit: 78 },
    });
    expect(elenaGld.projectedLookThroughWeightPct).toBeCloseTo(9.88, 1);
    expect(elenaGld.postTradeLiquidCashUsd).toBe(47_000);
    expect(elenaGld.preferredAlternativeSummary).toMatch(/Trim Overweight NVDA/i);
  });

  it("Audit 4: point-in-time learning loop blocks look-ahead bias and flags Lucky Outcome / Weak Process instead of rewarding bad research", () => {
    const loop = new KnowledgeLoopService(
      {
        saveDecision: () => {},
        listDecisions: () => [],
        getDecision: () => null,
      },
      {
        providerName: "mock",
        fetchPriceWindow: async () => {
          throw new Error("not used in PIT");
        },
      }
    );

    const decisions: ResearchDecision[] = [
      // Weak-process lucky gamble (tiny thesis, vague invalidation, 0 lineages, 98% overconfidence)
      {
        decisionId: "dec_lucky",
        investorId: "inv_elena_vance",
        investorSlug: "elena-vance",
        symbol: "NVDA",
        action: "Consider",
        expectedDirection: "up",
        confidence: 0.98,
        entryPrice: 100,
        horizonDays: 30,
        thesis: "Looks hot",
        keyDrivers: ["momentum"],
        invalidationCondition: "if bad",
        evidenceLineageIds: [],
        createdAt: "2026-09-01T12:00:00Z",
        outcomeStatus: "open",
        evaluatedAt: null,
        realizedPrice: null,
        realizedReturnPct: null,
        brierScore: null,
        userFeedback: null,
      },
      // Strong-process call evaluated strictly at 2026-10-01
      {
        decisionId: "dec_rigorous",
        investorId: "inv_elena_vance",
        investorSlug: "elena-vance",
        symbol: "GLD",
        action: "Consider",
        expectedDirection: "up",
        confidence: 0.72,
        entryPrice: 240,
        horizonDays: 30,
        thesis: "Real 10Y TIPS yields compressing 30 bps alongside central bank net purchases support gold.",
        keyDrivers: ["DFII10 real yield -30 bps", "WGC central bank demand"],
        invalidationCondition: "10Y real yield rises above 2.35% or GLD drops > 6%",
        evidenceLineageIds: ["lin_1", "lin_2"],
        createdAt: "2026-09-01T12:00:00Z",
        outcomeStatus: "open",
        evaluatedAt: null,
        realizedPrice: null,
        realizedReturnPct: null,
        brierScore: null,
        userFeedback: null,
      },
      // Future decision created AFTER asOfDate — must be invisible in PIT reconstruction!
      {
        decisionId: "dec_future",
        investorId: "inv_elena_vance",
        investorSlug: "elena-vance",
        symbol: "BTC",
        action: "Consider",
        expectedDirection: "up",
        confidence: 0.7,
        entryPrice: 90000,
        horizonDays: 30,
        thesis: "Future decision created after cutoff.",
        keyDrivers: ["ETF inflows"],
        invalidationCondition: "Drops > 15%",
        evidenceLineageIds: ["lin_3"],
        createdAt: "2026-11-15T12:00:00Z",
        outcomeStatus: "open",
        evaluatedAt: null,
        realizedPrice: null,
        realizedReturnPct: null,
        brierScore: null,
        userFeedback: null,
      },
    ];

    const pit = loop.reconstructPointInTime({
      decisions,
      asOfDateIso: "2026-10-01T23:59:59Z",
      historicalPricesBySymbol: {
        NVDA: [
          { date: "2026-09-01", close: 100 },
          { date: "2026-10-01", close: 118 }, // Lucky +18% gain!
          { date: "2026-11-15", close: 60 }, // Future crash (MUST NOT LEAK into 2026-10-01 PIT!)
        ],
        GLD: [
          { date: "2026-09-01", close: 240 },
          { date: "2026-10-01", close: 255 },
        ],
        SPY: [
          { date: "2026-09-01", close: 550 },
          { date: "2026-10-01", close: 561 }, // +2% benchmark
        ],
      },
    });

    // Future decision excluded; future NVDA crash ignored (zero look-ahead leakage!)
    expect(pit.visibleDecisionCount).toBe(2);
    const lucky = pit.evaluated.find((d) => d.decisionId === "dec_lucky")!;
    expect(lucky.realizedReturnPct).toBe(18);
    expect(lucky.excessReturnPct).toBe(16);
    expect(lucky.processQualityScore).toBeLessThan(65);
    expect(lucky.quadrant).toBe("bad_process_lucky_outcome");

    const rigorous = pit.evaluated.find((d) => d.decisionId === "dec_rigorous")!;
    expect(rigorous.processQualityScore).toBeGreaterThanOrEqual(85);
    expect(rigorous.quadrant).toBe("good_process_good_outcome");
    expect(pit.processVsOutcome.badProcessLuckyOutcome).toBe(1);
    expect(pit.processVsOutcome.goodProcessGoodOutcome).toBe(1);
  });
});
