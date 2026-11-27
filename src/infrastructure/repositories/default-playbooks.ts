import type { Playbook } from "@/core/domain/intelligence";

export const DEFAULT_PLAYBOOKS: Playbook[] = [
  {
    id: "pb_root_cause_gold",
    title: "Market Move Root-Cause Audit (Noise-Filtered)",
    category: "Market Root-Cause",
    description:
      "Authenticates primary macro/flow drivers, collapses syndicated copies by source lineage, separates unexplained residuals, and checks investor portfolio impact.",
    template:
      "Investigate an 8% drop in Gold (GLD/IAU): authenticate primary drivers (US real yields, DXY, central-bank demand, ETF flows), filter syndicated commentary noise, isolate what remains unexplained, and assess impact on {{INVESTOR_NAME}}'s holdings.",
    updatedAt: "2026-11-27T09:00:00Z",
  },
  {
    id: "pb_suitability_memo",
    title: "Investment Idea Suitability & Sizing Card",
    category: "Suitability & Sizing",
    description:
      "Evaluates an allocation against horizon, monthly surplus, emergency runway, concentration caps, and exclusions — returning Consider, Avoid, or No Action.",
    template:
      "Evaluate adding $50,000 of Bitcoin (BTC) or NVIDIA (NVDA) for {{INVESTOR_NAME}}. Check cash-flow surplus, emergency runway, concentration limits, and exclusions, then output a Recommendation Card.",
    updatedAt: "2026-11-27T09:00:00Z",
  },
  {
    id: "pb_portfolio_risk",
    title: "Portfolio Concentration & Correlation Audit",
    category: "Portfolio & Risk",
    description:
      "Audits single-asset concentration, overlapping macro factor risks, and liquidity buffers against investor goals.",
    template:
      "Audit {{INVESTOR_NAME}}'s full portfolio against concentration caps, overlapping rate/equity/crypto factor risk, and upcoming cash goals.",
    updatedAt: "2026-11-27T09:00:00Z",
  },
  {
    id: "pb_cashflow_capacity",
    title: "Cash-Flow Capacity & Runway Check",
    category: "Cash-Flow & Liquidity",
    description:
      "Computes true monthly investable surplus after essential living, debt, household costs, subscriptions, and goal savings.",
    template:
      "Compute {{INVESTOR_NAME}}'s exact monthly investable surplus and emergency runway, and specify how much new capital can safely be deployed this quarter.",
    updatedAt: "2026-11-27T09:00:00Z",
  },
];
