import type { RawFeedArticle } from "@/core/domain/market";
import type { ScopedTool } from "@/core/ports/agent";
import { EvidenceAuditService } from "@/core/services/evidence-audit.service";

/**
 * Direct noise/dedup audit tool delegating to pure `EvidenceAuditService`:
 * classifies authority, collapses syndicated copies via SHA-256 + shingles, and applies temporal guard.
 */
export function createSourceAuditTool(
  auditService = new EvidenceAuditService()
): ScopedTool {
  return {
    name: "audit_evidence_sources",
    category: "evidence",
    description:
      "Authenticate candidate articles/sources, classify primary official vs reputable secondary vs unverified noise, collapse syndicated copies into unique origin lineages via SHA-256 + shingle similarity, and flag post-hoc commentary.",
    inputSchema: {
      type: "object",
      properties: {
        items_json: {
          type: "string",
          description:
            "JSON array of candidate items: [{ url, title, text, publishedAt }].",
        },
        move_start_iso: {
          type: "string",
          description: "Optional ISO start timestamp of the market move for temporal labeling.",
        },
        move_end_iso: {
          type: "string",
          description: "Optional ISO end timestamp of the market move.",
        },
        drop_unverified_noise: {
          type: "boolean",
          description: "When true, excludes unverified noise domains into auditTrailRejected.",
        },
      },
      required: ["items_json"],
    },
    async execute(args) {
      let items: RawFeedArticle[] = [];
      try {
        items = JSON.parse(String(args.items_json || "[]")) as RawFeedArticle[];
      } catch {
        return { status: "error", message: "items_json must be a valid JSON array." };
      }

      const report = auditService.audit({
        items,
        query: typeof args.query === "string" ? args.query : undefined,
        moveStartIso:
          typeof args.move_start_iso === "string" ? args.move_start_iso : undefined,
        moveEndIso:
          typeof args.move_end_iso === "string" ? args.move_end_iso : undefined,
        dropUnverifiedNoise: Boolean(args.drop_unverified_noise),
      });

      return {
        inputCount: report.inputCount,
        uniqueOriginLineages: report.keptLineageCount,
        duplicatesCollapsed: report.syndicatedDuplicatesCollapsed,
        noiseDomainsRejected: report.noiseDomainsRejected,
        lineages: report.lineages.map((l) => ({
          lineageId: l.lineageId,
          originUrl: l.canonicalUrl,
          title: l.title,
          authority: l.authority,
          temporalRelation: l.temporalRelation,
          reliabilityScore: l.reliabilityScore,
          relevanceScore: l.relevanceScore,
          compositeScore: l.compositeScore,
          syndicatedCopyCount: l.syndicatedCopyCount,
        })),
        claims: report.claims,
        conflicts: report.conflicts,
        auditTrailRejected: report.auditTrailRejected,
      };
    },
  };
}
