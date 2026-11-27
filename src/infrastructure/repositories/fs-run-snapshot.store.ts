import * as fs from "node:fs";
import * as path from "node:path";
import type { RunSnapshot } from "@/core/domain/run-snapshot";
import type { RunSnapshotStorePort } from "@/core/ports/snapshots";
import type { PostgresSyncBridge } from "@/infrastructure/db/postgres-sync.bridge";

/**
 * Append-only immutable JSONL store for point-in-time research run snapshots.
 * Captures exact promptHash, marketDataAsOf, modelProvider, tool provenance,
 * and verification metrics for look-ahead-free reproducibility & compliance audits.
 */
export class FsRunSnapshotStore implements RunSnapshotStorePort {
  private readonly filePath: string;

  constructor(
    dataDir: string,
    private readonly pgSync?: PostgresSyncBridge
  ) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, "run-snapshots.jsonl");
  }

  appendSnapshot(snapshot: RunSnapshot): void {
    fs.appendFileSync(this.filePath, `${JSON.stringify(snapshot)}\n`, "utf-8");
    this.pgSync?.syncSnapshot(snapshot);
  }

  listSnapshots(limit = 60): RunSnapshot[] {
    if (!fs.existsSync(this.filePath)) return [];
    const lines = fs
      .readFileSync(this.filePath, "utf-8")
      .split("\n")
      .filter((l) => l.trim().length > 0);
    const items: RunSnapshot[] = [];
    for (const line of lines) {
      try {
        items.push(JSON.parse(line) as RunSnapshot);
      } catch {
        // Ignore malformed line
      }
    }
    return items.slice(-limit).reverse();
  }

  listByInvestor(investorId: string, limit = 40): RunSnapshot[] {
    return this.listSnapshots(400)
      .filter((s) => s.investorId === investorId)
      .slice(0, limit);
  }
}
