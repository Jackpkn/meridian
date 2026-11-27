import type { ScopedTool } from "@/core/ports/agent";
import type {
  InvestorRepositoryPort,
  MemoryStorePort,
} from "@/core/ports/repositories";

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

      const noteText = String(args.note_text || "").trim();
      if (!noteText) {
        return { status: "error", message: "note_text is required for append_memory." };
      }

      const res = memory.appendMemory({
        investorSlug: slug,
        section,
        noteText,
      });
      const manifest = memory.writeAuditManifest({
        investorSlug: slug,
        action: `memory_${section}`,
        before: { section },
        after: { noteText, updatedFiles: res.updatedFiles },
      });

      return { status: "ok", ...res, auditManifest: manifest };
    },
  };
}
