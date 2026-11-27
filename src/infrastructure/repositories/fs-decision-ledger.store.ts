import * as fs from "node:fs";
import * as path from "node:path";
import type { ResearchDecision } from "@/core/domain/knowledge-loop";
import type { DecisionLedgerPort } from "@/core/ports/knowledge-loop";
import type { PostgresSyncBridge } from "@/infrastructure/db/postgres-sync.bridge";

/**
 * Persistent per-investor research decision & outcome ledger stored as JSONL
 * under `.meridian-data/research-history/<investorId>/decisions.jsonl`
 * (mirrored to PostgreSQL via Drizzle when `DATABASE_URL` is configured).
 */
export class FsDecisionLedgerStore implements DecisionLedgerPort {
  private readonly dir: string;

  constructor(
    dataDir: string,
    private readonly pgSync?: PostgresSyncBridge
  ) {
    this.dir = path.join(dataDir, "research-history");
  }

  private fileFor(investorId: string): string {
    const safe = investorId.replace(/[^a-zA-Z0-9_-]/g, "_");
    return path.join(this.dir, safe, "decisions.jsonl");
  }

  saveDecision(decision: ResearchDecision): void {
    const file = this.fileFor(decision.investorId);
    const existing = this.listDecisions(decision.investorId);
    const idx = existing.findIndex((d) => d.decisionId === decision.decisionId);
    if (idx >= 0) existing[idx] = decision;
    else existing.unshift(decision);

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      existing.map((d) => JSON.stringify(d)).join("\n") + "\n",
      "utf8"
    );
    this.pgSync?.syncDecision(decision);
  }

  listDecisions(investorId: string): ResearchDecision[] {
    const file = this.fileFor(investorId);
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    const out: ResearchDecision[] = [];
    for (const line of lines) {
      try {
        out.push(JSON.parse(line) as ResearchDecision);
      } catch {
        // Ignore malformed line
      }
    }
    return out;
  }

  getDecision(investorId: string, decisionId: string): ResearchDecision | null {
    return (
      this.listDecisions(investorId).find((d) => d.decisionId === decisionId) ?? null
    );
  }
}
