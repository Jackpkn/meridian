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
