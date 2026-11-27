import type { ScopedTool } from "@/core/ports/agent";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import { KnowledgeLoopService } from "@/core/services/knowledge-loop.service";

/**
 * Closed Knowledge Loop Tool (`knowledge_loop`):
 * Logs structured recommendations/theses, captures investor feedback, evaluates real market
 * outcomes & Brier calibration scores, and identifies what worked vs failed.
 */
export function createKnowledgeLoopTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  loopService: KnowledgeLoopService
): ScopedTool {
  return {
    name: "knowledge_loop",
    category: "memory",
    description:
      "Operate Meridian's closed Knowledge Loop for this investor: log a research decision/thesis with entry price & invalidation rule (`log_decision`), evaluate past logged theses against actual live market outcomes with hit-rate & Brier calibration scores (`evaluate_outcomes`), or attach investor feedback (`record_feedback`). Use `stage_portfolio_action` to propose controlled skills.md or weight updates after evaluation.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["log_decision", "evaluate_outcomes", "record_feedback"],
          description: "Knowledge loop operation.",
        },
        symbol: { type: "string", description: "Instrument symbol (e.g. GLD, NVDA, BTC)." },
        recommended_action: {
          type: "string",
          enum: ["Consider", "Hold / Monitor", "No Action", "Avoid"],
          description: "Recommendation recorded for the decision.",
        },
        expected_direction: {
          type: "string",
          enum: ["up", "down", "neutral"],
          description: "Expected directional outcome over horizon.",
        },
        confidence: {
          type: "number",
          description: "Calibrated probability estimate 0.0 to 1.0.",
        },
        entry_price: { type: "number", description: "Verified market price at decision time." },
        horizon_days: { type: "number", description: "Thesis evaluation horizon in days." },
        thesis: { type: "string", description: "Concise investment thesis summary." },
        key_drivers: {
          type: "array",
          items: { type: "string" },
          description: "Primary mathematical or catalyst drivers supporting the thesis.",
        },
        invalidation_condition: {
          type: "string",
          description: "Specific condition that invalidates the thesis.",
        },
        decision_id: { type: "string", description: "Decision ID when recording feedback." },
        feedback: { type: "string", description: "Advisor or investor outcome feedback." },
      },
      required: ["action"],
    },
    async execute(args) {
      const profile = investors.findByIdOrSlug(investorId);
      if (!profile) {
        return { status: "error", message: `Investor '${investorId}' not found.` };
      }
      const action = String(args.action || "evaluate_outcomes");

      if (action === "log_decision") {
        const entryPrice = Number(args.entry_price);
        if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
          return {
            status: "error",
            message: "entry_price must be a positive verified market price.",
          };
        }
        return loopService.logDecision({
          investorId: profile.investorId,
          investorSlug: profile.slug,
          symbol: String(args.symbol || "UNSPECIFIED").toUpperCase(),
          action:
            (args.recommended_action as "Consider" | "Hold / Monitor" | "No Action" | "Avoid") ||
            "Hold / Monitor",
          expectedDirection:
            (args.expected_direction as "up" | "down" | "neutral") || "neutral",
          confidence: Math.max(0, Math.min(1, Number(args.confidence) || 0.5)),
          entryPrice,
          horizonDays: Math.max(1, Number(args.horizon_days) || 30),
          thesis: String(args.thesis || "Logged research thesis"),
          keyDrivers: Array.isArray(args.key_drivers)
            ? args.key_drivers.map(String)
            : [],
          invalidationCondition: String(
            args.invalidation_condition || "Unspecified invalidation trigger"
          ),
          evidenceLineageIds: [],
        });
      }

      if (action === "record_feedback") {
        return loopService.recordFeedback({
          investorId: profile.investorId,
          decisionId: String(args.decision_id || ""),
          feedback: String(args.feedback || ""),
        });
      }

      return loopService.evaluateOutcomes({
        investorId: profile.investorId,
        investorName: profile.displayName,
      });
    },
  };
}
