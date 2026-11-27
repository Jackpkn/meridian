import type { ScopedTool } from "@/core/ports/agent";
import type { PrimaryFeedPort } from "@/core/ports/market";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";
import type { RelevanceWeights } from "@/core/services/claim-analyzer.service";
import { GeminiClaimExtractorAdapter } from "@/infrastructure/ai/gemini-claim-extractor.adapter";

/**
 * Primary Official Feed Fetcher + Noise/Claim/Conflict Pipeline:
 * 1. Pulls official central bank/agency RSS + domain-locked wires
 * 2. Deduplicates (canonical URL + SHA-256 + 64-bit SimHash + Jaccard shingles)
 * 3. Scores with configurable 5-component relevance formula R = wE*E + wT*T + wM*M + wS*S + wN*N
 * 4. Extracts atomic claims (deterministic + optional Gemini Flash structured span extractor) & flags conflicts
 */
export function createPrimaryEvidenceTool(
  feedPort: PrimaryFeedPort,
  auditService: EvidenceAuditService,
  claimExtractor?: GeminiClaimExtractorAdapter
): ScopedTool {
  return {
    name: "fetch_primary_evidence",
    category: "evidence",
    description:
      "Fetch live official primary releases (Fed, ECB, BoE, BLS, SEC) + domain-locked wires (Reuters/FT/Bloomberg/WSJ/AP via GDELT/Tavily), deduplicate via SHA-256 + 64-bit SimHash, score with configurable relevance weights, extract atomic claims, detect contradictions, and label pre-move vs post-hoc timing.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Topic or catalyst query (e.g. 'NVIDIA export restrictions semiconductors').",
        },
        lookback_days: {
          type: "number",
          description: "How many days back to search primary releases (default 14).",
        },
        move_start_iso: {
          type: "string",
          description: "Optional ISO timestamp when the move began for temporal causality labeling.",
        },
        move_end_iso: {
          type: "string",
          description: "Optional ISO timestamp when the move ended.",
        },
        use_llm_claim_extractor: {
          type: "boolean",
          description:
            "When true, also runs Gemini Flash structured JSON claim extraction with exact evidence spans on surviving lineages.",
        },
        relevance_weights_json: {
          type: "string",
          description:
            "Optional JSON overriding relevance weights: { entity, time, mechanism, source, novelty }.",
        },
      },
      required: ["query"],
    },
    async execute(args) {
      const query = String(args.query || "markets macro policy").trim();
      const lookbackDays = Math.min(60, Math.max(1, Number(args.lookback_days) || 14));
      const moveStartIso =
        typeof args.move_start_iso === "string" ? args.move_start_iso : undefined;
      const moveEndIso =
        typeof args.move_end_iso === "string" ? args.move_end_iso : undefined;

      let relevanceWeights: Partial<RelevanceWeights> | undefined;
      if (typeof args.relevance_weights_json === "string" && args.relevance_weights_json.trim()) {
        try {
          relevanceWeights = JSON.parse(args.relevance_weights_json) as Partial<RelevanceWeights>;
        } catch {
          // Ignore malformed override and use normalized defaults
        }
      }

      const raw = await feedPort.fetchPrimaryArticles({
        query,
        lookbackDays,
        maxItems: 25,
      });

      const audited = auditService.audit({
        items: raw.articles,
        query,
        moveStartIso,
        moveEndIso,
        dropUnverifiedNoise: true,
        relevanceWeights,
      });

      let llmStructuredClaims: unknown[] = [];
      if (args.use_llm_claim_extractor && claimExtractor && audited.lineages.length > 0) {
        try {
          llmStructuredClaims = await claimExtractor.extractFromLineages(audited.lineages);
        } catch {
          // Deterministic atomic claims remain available even if Flash extractor is unreachable
        }
      }

      return {
        provider: feedPort.providerName,
        sourcesQueried: raw.sourcesQueried,
        feedWarnings: raw.warnings,
        ...audited,
        llmStructuredClaims,
      };
    },
  };
}
