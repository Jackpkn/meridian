import * as path from "node:path";
import type { AgentRuntimePort } from "@/core/ports/agent";
import { ApprovalGateService } from "@/core/services/approval-gate.service";
import { CrossAssetDiscoveryService } from "@/core/services/cross-asset-discovery.service";
import { DecisionScoringService } from "@/core/services/decision-scoring.service";
import { EconomicGraphService } from "@/core/services/economic-graph.service";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";
import { HistoryCompactorService } from "@/core/services/history-compactor.service";
import { KnowledgeLoopService } from "@/core/services/knowledge-loop.service";
import { OutputVerificationService } from "@/core/services/output-verification.service";
import { PromptCompilerService } from "@/core/services/prompt-compiler.service";
import { QuantAttributionService } from "@/core/services/quant-attribution.service";
import { QuantSandboxService } from "@/core/services/quant-sandbox.service";
import { SuitabilityService } from "@/core/services/suitability.service";
import { VisualBriefService } from "@/core/services/visual-brief.service";
import { WealthOrchestratorService } from "@/core/services/wealth-orchestrator.service";
import { ClaudeAgentRuntime } from "./ai/claude-agent.runtime";
import { DevilAdvocateCriticAdapter } from "./ai/devil-advocate-critic.adapter";
import { GeminiAgentRuntime } from "./ai/gemini-agent.runtime";
import { GeminiClaimExtractorAdapter } from "./ai/gemini-claim-extractor.adapter";
import { PostgresSyncBridge } from "./db/postgres-sync.bridge";
import { ThreadLockManager } from "./locks/thread-lock.manager";
import { BinanceDerivativesAdapter } from "./market/binance-derivatives.adapter";
import { FredMacroAdapter } from "./market/fred-macro.adapter";
import { OfficialRssFeedAdapter } from "./market/official-rss-feed.adapter";
import { SecEdgarAdapter } from "./market/sec-edgar.adapter";
import { SecFundamentalsAdapter } from "./market/sec-fundamentals.adapter";
import { YahooBinancePriceAdapter } from "./market/yahoo-binance-price.adapter";
import { FileKnowledgeGraphStore } from "./repositories/file-graph.store";
import { FsDecisionLedgerStore } from "./repositories/fs-decision-ledger.store";
import { FsInvestorRepository } from "./repositories/fs-investor.repository";
import { FsMemoryStore } from "./repositories/fs-memory.store";
import { FsRunSnapshotStore } from "./repositories/fs-run-snapshot.store";
import { JsonlConversationStore } from "./repositories/jsonl-conversation.store";
import { createCryptoDerivativesTool } from "./tools/crypto-derivatives.tool";
import { createDecisionScoringTool } from "./tools/decision-score.tool";
import { createCrossAssetDiscoveryTool } from "./tools/discover-cross-asset.tool";
import { createFundamentalsTool } from "./tools/fundamentals.tool";
import { createKnowledgeGraphTool } from "./tools/knowledge-graph.tool";
import { createKnowledgeLoopTool } from "./tools/knowledge-loop.tool";
import { createLookThroughExposureTool } from "./tools/lookthrough-exposure.tool";
import { createMacroDriversTool } from "./tools/macro-drivers.tool";
import { createMarketPriceTool } from "./tools/market-price.tool";
import { createPortfolioRiskTool } from "./tools/portfolio-risk.tool";
import { createPrimaryEvidenceTool } from "./tools/primary-evidence.tool";
import { createQuantAttributionTool } from "./tools/quant-attribution.tool";
import { createQuantWorkbenchTool } from "./tools/quant-workbench.tool";
import { createSecFilingsTool } from "./tools/sec-filings.tool";
import { InvestorToolRegistry } from "./tools/tool-registry";
import { createUniverseScreenerTool } from "./tools/universe-screener.tool";

export interface AppContainer {
  investors: FsInvestorRepository;
  memory: FsMemoryStore;
  conversations: JsonlConversationStore;
  locks: ThreadLockManager;
  tools: InvestorToolRegistry;
  suitability: SuitabilityService;
  quant: QuantAttributionService;
  evidenceAudit: EvidenceAuditService;
  knowledgeGraph: FileKnowledgeGraphStore;
  decisionLedger: FsDecisionLedgerStore;
  snapshots: FsRunSnapshotStore;
  knowledgeLoop: KnowledgeLoopService;
  runtime: AgentRuntimePort;
  orchestrator: WealthOrchestratorService;
}

interface PersistentStores {
  memory: FsMemoryStore;
  investors: FsInvestorRepository;
  conversations: JsonlConversationStore;
  knowledgeGraph: FileKnowledgeGraphStore;
  decisionLedger: FsDecisionLedgerStore;
  snapshots: FsRunSnapshotStore;
  locks: ThreadLockManager;
}

const globalRef = globalThis as unknown as {
  meridianStores?: PersistentStores;
};

function selectRuntime(): AgentRuntimePort {
  const explicitProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (explicitProvider === "anthropic" && process.env.ANTHROPIC_API_KEY?.trim()) {
    return new ClaudeAgentRuntime(process.env.ANTHROPIC_API_KEY.trim());
  }

  return new GeminiAgentRuntime({
    apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    useVertexAi: process.env.GOOGLE_GENAI_USE_VERTEXAI !== "false",
    vertexProject: process.env.GOOGLE_CLOUD_PROJECT,
    vertexLocation: process.env.GOOGLE_CLOUD_LOCATION,
    model: process.env.AI_MODEL || process.env.GEMINI_MODEL,
    fallbackModel: process.env.AI_FALLBACK_MODEL || process.env.GEMINI_FALLBACK_MODEL,
  });
}

/**
 * Single Composition Root (Dependency Inversion Principle).
 * Keeps stateful stores cached across dev HMR while wiring fresh stateless services & AI runtime.
 */
export function getContainer(): AppContainer {
  const investorsRoot =
    process.env.INVESTORS_CONTEXT_PATH || path.resolve(process.cwd(), "investors");
  const dataDir =
    process.env.MERIDIAN_DATA_DIR || path.resolve(process.cwd(), ".meridian-data");

  const suitability = new SuitabilityService();
  const quant = new QuantAttributionService();
  const quantSandbox = new QuantSandboxService();
  const evidenceAudit = new EvidenceAuditService();
  const economicGraph = new EconomicGraphService();
  const crossAssetDiscovery = new CrossAssetDiscoveryService(economicGraph);
  const decisionScoring = new DecisionScoringService(suitability);

  if (!globalRef.meridianStores) {
    const pgSync = new PostgresSyncBridge();
    const memory = new FsMemoryStore(investorsRoot, dataDir);
    const investors = new FsInvestorRepository(
      investorsRoot,
      dataDir,
      memory,
      suitability,
      pgSync
    );
    const conversations = new JsonlConversationStore(investors, dataDir, pgSync);
    const knowledgeGraph = new FileKnowledgeGraphStore(dataDir);
    const decisionLedger = new FsDecisionLedgerStore(dataDir, pgSync);
    const snapshots = new FsRunSnapshotStore(dataDir, pgSync);
    const locks = new ThreadLockManager();

    // Seed illustrative Point-in-Time Track Record theses on first boot (only if ledger is empty)
    if (decisionLedger.listDecisions("inv_david_chen").length === 0) {
      decisionLedger.saveDecision({
        decisionId: "dec_seed_david_sgov",
        investorId: "inv_david_chen",
        investorSlug: "david-chen",
        symbol: "SGOV",
        action: "Consider",
        expectedDirection: "up",
        confidence: 0.82,
        entryPrice: 100.25,
        horizonDays: 30,
        thesis:
          "Park excess capital-preservation cash in 0–3M Treasury bills (SGOV, 9 bps ER) ahead of scheduled tuition outflows instead of stretching for high-yield credit spread.",
        keyDrivers: ["FRED DGS2 yield advantage", "Zero duration drawdown", "18-mo liquidity floor"],
        invalidationCondition: "Fed cuts front-end rate below 2.0% or liquidity buffer drops below 18 months",
        evidenceLineageIds: ["lin_fred_dgs2", "lin_fed_fomc"],
        createdAt: "2026-10-05T14:00:00Z",
        reviewDueAt: "2026-12-05T14:00:00Z",
        invalidationStatus: "intact",
        outcomeStatus: "correct",
        evaluatedAt: "2026-11-05T14:00:00Z",
        realizedPrice: 100.68,
        realizedReturnPct: 0.43,
        benchmarkSymbol: "VOO",
        benchmarkReturnPct: -1.8,
        excessReturnPct: 2.23,
        processQualityScore: 92,
        quadrant: "good_process_good_outcome",
        brierScore: 0.0324,
        userFeedback: "Preserved full tuition runway with zero drawdown during October volatility.",
      });
      decisionLedger.saveDecision({
        decisionId: "dec_seed_david_gld",
        investorId: "inv_david_chen",
        investorSlug: "david-chen",
        symbol: "GLD",
        action: "Hold / Monitor",
        expectedDirection: "up",
        confidence: 0.64,
        entryPrice: 372.1,
        horizonDays: 30,
        thesis:
          "Maintain 12.5% physical gold hedge backed by central-bank bullion demand and anchored 10Y TIPS real yields, sizing inside the 15% commodities cap.",
        keyDrivers: ["FRED DFII10 real yields", "WGC central bank reserves", "Inflation hedge"],
        invalidationCondition: "GLD drops >6% in 30 days or high-yield OAS spikes >50 bps triggering dash-for-cash liquidation",
        evidenceLineageIds: ["lin_fred_dfii10", "lin_wgc_q3"],
        createdAt: "2026-10-20T14:00:00Z",
        reviewDueAt: "2026-11-20T14:00:00Z",
        invalidationStatus: "tripped",
        outcomeStatus: "incorrect",
        evaluatedAt: "2026-11-20T14:00:00Z",
        realizedPrice: 332.6,
        realizedReturnPct: -10.62,
        benchmarkSymbol: "VOO",
        benchmarkReturnPct: -2.4,
        excessReturnPct: -8.22,
        processQualityScore: 88,
        quadrant: "good_process_bad_luck",
        brierScore: 0.4096,
        userFeedback: "Thesis process was rigorous, but credit-spread dash-for-cash tripped our 6% review rule — monitor credit OAS closely.",
      });
    }
    if (decisionLedger.listDecisions("inv_elena_vance").length === 0) {
      decisionLedger.saveDecision({
        decisionId: "dec_seed_elena_nvda_lucky",
        investorId: "inv_elena_vance",
        investorSlug: "elena-vance",
        symbol: "NVDA",
        action: "Consider",
        expectedDirection: "up",
        confidence: 0.94,
        entryPrice: 130.0,
        horizonDays: 30,
        thesis: "AI momentum looks hot after social headlines.",
        keyDrivers: ["momentum"],
        invalidationCondition: "if it drops",
        evidenceLineageIds: [],
        createdAt: "2026-09-15T14:00:00Z",
        reviewDueAt: "2026-10-15T14:00:00Z",
        invalidationStatus: "intact",
        outcomeStatus: "correct",
        evaluatedAt: "2026-10-15T14:00:00Z",
        realizedPrice: 148.46,
        realizedReturnPct: 14.2,
        benchmarkSymbol: "VOO",
        benchmarkReturnPct: 2.1,
        excessReturnPct: 12.1,
        processQualityScore: 34,
        quadrant: "bad_process_lucky_outcome",
        brierScore: 0.0036,
        userFeedback: "Flagged by 2x2 Process-vs-Outcome audit: rallied on luck despite zero primary evidence, 94% overconfidence, and weak invalidation — do NOT reinforce this heuristic.",
      });
      decisionLedger.saveDecision({
        decisionId: "dec_seed_elena_iau_open",
        investorId: "inv_elena_vance",
        investorSlug: "elena-vance",
        symbol: "IAU",
        action: "Hold / Monitor",
        expectedDirection: "up",
        confidence: 0.62,
        entryPrice: 74.5,
        horizonDays: 30,
        thesis:
          "Retain lower-fee 25 bps IAU gold sleeve as uncorrelated ballast against semiconductors/crypto concentration, staging any additions only after NVDA look-through cap breach is trimmed.",
        keyDrivers: ["25 bps ER advantage over GLD", "Cross-asset diversification", "Real yield sensitivity"],
        invalidationCondition: "10Y TIPS real yield breaks above 2.95% sustained for 10 sessions",
        evidenceLineageIds: ["lin_fred_dfii10", "lin_sec_iau_nport"],
        createdAt: "2026-11-01T14:00:00Z",
        reviewDueAt: "2026-12-01T14:00:00Z",
        invalidationStatus: "intact",
        outcomeStatus: "open",
        evaluatedAt: null,
        realizedPrice: null,
        realizedReturnPct: null,
        processQualityScore: 86,
        quadrant: null,
        brierScore: null,
        userFeedback: null,
      });
    }

    // Bootstrap-mirror seeded profiles into Postgres when DATABASE_URL is active
    if (pgSync.enabled) {
      for (const p of investors.listProfiles()) {
        const ctx = investors.loadContext(p.investorId);
        pgSync.syncInvestor(p, ctx?.skillsMarkdown ?? "");
      }
      for (const t of conversations.listThreads()) {
        pgSync.syncThread(t);
      }
    }

    globalRef.meridianStores = {
      memory,
      investors,
      conversations,
      knowledgeGraph,
      decisionLedger,
      snapshots,
      locks,
    };
  }

  const { memory, investors, conversations, knowledgeGraph, decisionLedger, snapshots, locks } =
    globalRef.meridianStores;

  const secUserAgent = process.env.SEC_EDGAR_USER_AGENT?.trim();
  const pricePort = new YahooBinancePriceAdapter();
  const macroPort = new FredMacroAdapter(process.env.FRED_API_KEY?.trim());
  const derivativesPort = new BinanceDerivativesAdapter();
  const secPort = new SecEdgarAdapter(secUserAgent);
  const fundamentalsPort = new SecFundamentalsAdapter(secUserAgent);
  const feedPort = new OfficialRssFeedAdapter({
    secUserAgent,
    tavilyApiKey: process.env.TAVILY_API_KEY?.trim(),
  });
  const claimExtractor = new GeminiClaimExtractorAdapter();
  const knowledgeLoop = new KnowledgeLoopService(decisionLedger, pricePort);

  const tools = new InvestorToolRegistry(investors, memory, suitability);
  tools.registerFactory(() => createMarketPriceTool(pricePort));
  tools.registerFactory(() => createMacroDriversTool(macroPort));
  tools.registerFactory(() =>
    createQuantAttributionTool(pricePort, macroPort, quant, economicGraph)
  );
  tools.registerFactory(() =>
    createCrossAssetDiscoveryTool(pricePort, economicGraph, crossAssetDiscovery, knowledgeGraph)
  );
  tools.registerFactory(() => createCryptoDerivativesTool(derivativesPort));
  tools.registerFactory(() => createSecFilingsTool(secPort));
  tools.registerFactory(() => createFundamentalsTool(fundamentalsPort));
  tools.registerFactory(() => createKnowledgeGraphTool(knowledgeGraph));
  tools.registerFactory(() =>
    createPrimaryEvidenceTool(feedPort, evidenceAudit, claimExtractor)
  );
  tools.registerFactory((investorId) =>
    createQuantWorkbenchTool({
      investorId,
      investors,
      suitability,
      pricePort,
      macroPort,
      sandbox: quantSandbox,
    })
  );
  tools.registerFactory((investorId) =>
    createDecisionScoringTool(investorId, investors, decisionScoring)
  );
  tools.registerFactory((investorId) =>
    createKnowledgeLoopTool(investorId, investors, knowledgeLoop)
  );
  tools.registerFactory((investorId) =>
    createLookThroughExposureTool(investorId, investors, suitability)
  );
  tools.registerFactory((investorId) =>
    createPortfolioRiskTool({
      investorId,
      investors,
      suitability,
      pricePort,
    })
  );
  tools.registerFactory((investorId) =>
    createUniverseScreenerTool({
      investorId,
      investors,
      pricePort,
    })
  );

  const runtime = selectRuntime();
  const approvalGate = new ApprovalGateService({
    investors,
    memory,
    conversations,
    locks,
  });

  const orchestrator = new WealthOrchestratorService({
    investors,
    memory,
    conversations,
    tools,
    runtime,
    locks,
    promptCompiler: new PromptCompilerService(),
    historyCompactor: new HistoryCompactorService(),
    approvalGate,
    decisionLedger,
    snapshots,
    outputVerifier: new OutputVerificationService(),
    visualBrief: new VisualBriefService(),
    critic: new DevilAdvocateCriticAdapter(),
  });

  return {
    investors,
    memory,
    conversations,
    locks,
    tools,
    suitability,
    quant,
    evidenceAudit,
    knowledgeGraph,
    decisionLedger,
    snapshots,
    knowledgeLoop,
    runtime,
    orchestrator,
  };
}
