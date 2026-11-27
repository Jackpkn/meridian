import type { RunSnapshot } from "../domain/run-snapshot";

export interface RunSnapshotStorePort {
  appendSnapshot(snapshot: RunSnapshot): void;
  listSnapshots(limit?: number): RunSnapshot[];
  listByInvestor(investorId: string, limit?: number): RunSnapshot[];
}
