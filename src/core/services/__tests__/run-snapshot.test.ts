import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { FsRunSnapshotStore } from "@/infrastructure/repositories/fs-run-snapshot.store";

describe("FsRunSnapshotStore (Immutable Point-in-Time Reproducibility Ledger)", () => {
  it("persists and retrieves frozen point-in-time run snapshots in reverse chronological order", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-snaps-"));
    try {
      const store = new FsRunSnapshotStore(tmpDir);
      store.appendSnapshot({
        snapshotId: "snap_1",
        runId: "run_1",
        threadId: "thr_1",
        investorId: "inv_david_chen",
        investorName: "David Chen",
        question: "Why did gold fall?",
        researchTimestamp: "2026-11-27T10:00:00Z",
        marketDataAsOf: "2026-11-26",
        investorProfileAsOf: "2026-11-27",
        modelProvider: "vertex:gemini-4-argon",
        promptHash: "a1b2c3d4e5f6",
        toolsExecuted: ["fetch_market_price_window", "run_quant_attribution"],
        sourceUrls: ["https://fred.stlouisfed.org/series/bamlh0a0hym2"],
        verificationStatus: "verified",
        groundingRatePct: 100,
        unverifiedCount: 0,
        criticVerdict: "sound",
        dataQualityWarnings: [],
        answerExcerpt: "Gold fell -10.98% driven by credit spreads.",
      });
      store.appendSnapshot({
        snapshotId: "snap_2",
        runId: "run_2",
        threadId: "thr_2",
        investorId: "inv_elena_vance",
        investorName: "Elena Vance",
        question: "Check NVDA concentration",
        researchTimestamp: "2026-11-27T11:00:00Z",
        marketDataAsOf: "2026-11-27",
        investorProfileAsOf: "2026-11-27",
        modelProvider: "vertex:gemini-4-argon",
        promptHash: "f6e5d4c3b2a1",
        toolsExecuted: ["analyze_portfolio_lookthrough"],
        sourceUrls: [],
        verificationStatus: "verified",
        groundingRatePct: 100,
        unverifiedCount: 0,
        criticVerdict: "caution",
        dataQualityWarnings: [],
        answerExcerpt: "True NVDA look-through weight is 27.48%.",
      });

      const all = store.listSnapshots();
      expect(all).toHaveLength(2);
      expect(all[0].snapshotId).toBe("snap_2");
      expect(all[1].promptHash).toBe("a1b2c3d4e5f6");

      const davidOnly = store.listByInvestor("inv_david_chen");
      expect(davidOnly).toHaveLength(1);
      expect(davidOnly[0].marketDataAsOf).toBe("2026-11-26");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
