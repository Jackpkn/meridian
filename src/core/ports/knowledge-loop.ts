import type { ResearchDecision } from "../domain/knowledge-loop";

export interface DecisionLedgerPort {
  saveDecision(decision: ResearchDecision): void;
  listDecisions(investorId: string): ResearchDecision[];
  getDecision(investorId: string, decisionId: string): ResearchDecision | null;
}
