import type { ScopedTool } from "@/core/ports/agent";
import type {
  InvestorRepositoryPort,
  MemoryStorePort,
} from "@/core/ports/repositories";
import { PiiSafetyGuardService } from "@/core/services/pii-safety-guard.service";

const safetyGuard = new PiiSafetyGuardService();

export function createInvestorMemoryTool(
  investorId: string,
  investors: InvestorRepositoryPort,
  memory: MemoryStorePort
): ScopedTool {
  const profile = investors.findByIdOrSlug(investorId);
  const slug = profile?.slug ?? investorId;
  const name = profile?.displayName ?? investorId;

  return {
    name: "investor_memory",
    category: "memory",
    description: `Read workspace documents (skills.md, preferences.md, goals.md, uploads) or record confirmed research/preference memory for ${name}.`,
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["read_file", "append_memory"],
          description: "Read a workspace document or persist a new memory entry.",
        },
        file_path: {
          type: "string",
          description: "Relative path inside investor workspace (e.g. skills.md, goals.md).",
        },
        section: {
          type: "string",
          enum: [
            "working_memory",
            "skills_rule",
            "preferences_update",
            "goals_update",
            "research_note",
            "period_review",
          ],
          description: "Memory category when appending.",
        },
        note_text: {
          type: "string",
          description: "Concise verified note or confirmed preference to record.",
        },
      },
      required: ["action"],
    },
    async execute(args) {
      const action = String(args.action || "read_file");
      if (action === "read_file") {
        const target = String(args.file_path || "skills.md");
        return memory.readWorkspaceFile(slug, target);
      }

      const section = (
        [
          "working_memory",
          "skills_rule",
          "preferences_update",
          "goals_update",
          "research_note",
          "period_review",
        ].includes(String(args.section))
          ? String(args.section)
          : "working_memory"
      ) as
        | "working_memory"
        | "skills_rule"
        | "preferences_update"
        | "goals_update"
        | "research_note"
        | "period_review";

      const rawNoteText = String(args.note_text || "").trim();
      if (!rawNoteText) {
        return { status: "error", message: "note_text is required for append_memory." };
      }

      // OWASP ASI06 Memory Poisoning defense: block prompt-injection directives from entering persistent memory
      const injectionHits = safetyGuard.detectPromptInjection(rawNoteText);
      if (injectionHits.length > 0) {
        return {
          status: "blocked",
          message: `Blocked memory write: detected untrusted instruction/memory-poisoning pattern (${injectionHits.map((h) => `${h.owaspCode}:${h.rule}`).join(", ")}).`,
          findings: injectionHits,
        };
      }

      // OWASP LLM02 defense: deterministically redact PII/secrets before persisting memory or audit manifest
      const piiRes = safetyGuard.scanAndRedactPii(rawNoteText);
      const noteText = piiRes.redactedText;

      const res = memory.appendMemory({
        investorSlug: slug,
        section,
        noteText,
      });
      const manifest = memory.writeAuditManifest({
        investorSlug: slug,
        action: `memory_${section}`,
        before: { section },
        after: {
          noteText,
          updatedFiles: res.updatedFiles,
          piiRedactedCount: piiRes.findings.length,
        },
      });

      return {
        status: "ok",
        ...res,
        piiRedactedCount: piiRes.findings.length,
        auditManifest: manifest,
      };
    },
  };
}
