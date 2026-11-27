import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DecisionScoringService } from "../decision-scoring.service";
import { KnowledgeLoopService } from "../knowledge-loop.service";
import { SuitabilityService } from "../suitability.service";
import { FileKnowledgeGraphStore } from "@/infrastructure/repositories/file-graph.store";
import { FsDecisionLedgerStore } from "@/infrastructure/repositories/fs-decision-ledger.store";
import { FsInvestorRepository } from "@/infrastructure/repositories/fs-investor.repository";
import { FsMemoryStore } from "@/infrastructure/repositories/fs-memory.store";
import type { MarketPricePort } from "@/core/ports/market";

const stubPricePort: MarketPricePort = {
  providerName: "test-stub",
  async fetchPriceWindow({ symbol }) {
    return {
      requestedSymbol: symbol,
      resolvedSymbol: symbol,
      provider: "test-stub",
      currency: "USD",
      lookbackDays: 7,
      windowStart: "2026-11-20",
      windowEnd: "2026-11-27",
      startClose: 100,
      endClose: 112,
      returnPct: 12,
      peakHigh: 113,
      peakDate: "2026-11-27",
      troughLow: 99,
      troughDate: "2026-11-20",
      peakToTroughPct: -1,
      latestVolume: 1000,
      averageVolume: 1000,
      volumeZScore: 0,
      bars: [],
    };
  },
};

describe("DecisionScoring, KnowledgeLoop & 3-Layer KnowledgeGraph", () => {
  const investorsRoot = path.resolve(process.cwd(), "investors");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-pillars-"));

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const suitability = new SuitabilityService();
  const memory = new FsMemoryStore(investorsRoot, tmpDir);
  const investors = new FsInvestorRepository(investorsRoot, tmpDir, memory, suitability);

  it("normalizes arbitrary custom weights and enforces David Chen's crypto exclusion even on a 95/100 score", () => {
    const scoring = new DecisionScoringService(suitability);
    const david = investors.findByIdOrSlug("david-chen")!;

    const card = scoring.evaluate({
      profile: david,
      symbol: "BTC",
      proposedAmountUsd: 50_000,
      factorScores: { quantitative: 95, liquidity: 95, positioning: 90 },
      customWeights: { quantitative: 2, liquidity: 1, positioning: 1 },
    });

    expect(card.compositeResearchScore).toBeGreaterThan(90);
    expect(card.effectiveWeights.quantitative).toBeCloseTo(0.5, 2);
    expect(card.finalDecision).toBe("Avoid");
    expect(card.overrideReason).toContain("hard exclusion");
  });

  it("closes the Knowledge Loop: logs decisions, evaluates live outcomes & Brier calibration, and records feedback", async () => {
    const ledger = new FsDecisionLedgerStore(tmpDir);
    const loop = new KnowledgeLoopService(ledger, stubPricePort);
    const elena = investors.findByIdOrSlug("elena-vance")!;

    const logged = loop.logDecision({
      investorId: elena.investorId,
      investorSlug: elena.slug,
      symbol: "IAU",
      action: "Consider",
      expectedDirection: "up",
      confidence: 0.8,
      entryPrice: 100,
      horizonDays: 30,
      thesis: "Real yield stabilization supports bullion recovery",
      keyDrivers: ["DFII10 stabilization", "Central bank reserve demand"],
      invalidationCondition: "US 10Y real yield breaks above 2.5%",
      evidenceLineageIds: ["lin_1"],
    });

    loop.recordFeedback({
      investorId: elena.investorId,
      decisionId: logged.decisionId,
      feedback: "Entry timing was accurate.",
    });

    const evalRes = await loop.evaluateOutcomes({
      investorId: elena.investorId,
      investorName: elena.displayName,
    });

    expect(evalRes.evaluatedCount).toBe(1);
    expect(evalRes.directionalHitRatePct).toBe(100);
    // Brier score for confidence 0.8 on a correct outcome (1) = (0.8 - 1)^2 = 0.04
    expect(evalRes.meanBrierScore).toBeCloseTo(0.04, 3);
    expect(evalRes.whatWorked.length).toBeGreaterThan(0);
    expect(evalRes.decisions[0].userFeedback).toBe("Entry timing was accurate.");
  });

  it("traverses multi-hop indirect paths across Economic + Quantitative + Event layers in FileKnowledgeGraphStore", () => {
    const graph = new FileKnowledgeGraphStore(tmpDir);
    graph.recordEvent({
      eventId: "EVT_EXPORT_01",
      eventType: "EXPORT_RESTRICTION",
      title: "New AI GPU export limits",
      entities: ["NVDA", "SEMICONDUCTORS"],
      eventTime: "2026-11-23T10:00:00Z",
      sourceUrl: "https://www.sec.gov/example",
      abnormalReturnPct: -6.4,
    });

    const paths = graph.findMultiHopPaths({
      from: "US_INTEREST_RATES",
      to: "TSM",
      maxHops: 4,
    });
    expect(paths.some((p) => p.chainSummary.includes("US_REAL_YIELD") && p.chainSummary.includes("NVDA") && p.chainSummary.includes("TSM"))).toBe(true);

    const nvdaNeighbors = graph.getNeighbors("NVDA");
    expect(nvdaNeighbors.incoming.some((e) => e.edgeType === "EVENT")).toBe(true);
  });
});
