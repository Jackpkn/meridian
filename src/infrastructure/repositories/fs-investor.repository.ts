import * as fs from "node:fs";
import * as path from "node:path";
import {
  InvestorProfileSchema,
  type InvestorContext,
  type InvestorProfile,
  type InvestorWorkspaceFile,
} from "@/core/domain/investor";
import type {
  InvestorRepositoryPort,
  MemoryStorePort,
} from "@/core/ports/repositories";
import { SuitabilityService } from "@/core/services/suitability.service";

function readIfExists(filePath: string): string {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

export class FsInvestorRepository implements InvestorRepositoryPort {
  constructor(
    private readonly investorsRoot: string,
    private readonly dataDir: string,
    private readonly memoryStore: MemoryStorePort,
    private readonly suitability: SuitabilityService
  ) {}

  listProfiles(): InvestorProfile[] {
    if (!fs.existsSync(this.investorsRoot)) return [];
    const profiles: InvestorProfile[] = [];

    for (const entry of fs.readdirSync(this.investorsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const profilePath = path.join(this.investorsRoot, entry.name, "profile.json");
      if (!fs.existsSync(profilePath)) continue;
      try {
        const parsed = InvestorProfileSchema.parse(
          JSON.parse(fs.readFileSync(profilePath, "utf8"))
        );
        profiles.push(parsed);
      } catch {
        // Skip invalid profile directories
      }
    }

    return profiles.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  findByIdOrSlug(idOrSlug: string): InvestorProfile | null {
    const clean = idOrSlug.trim().toLowerCase();
    return (
      this.listProfiles().find(
        (p) =>
          p.investorId.toLowerCase() === clean || p.slug.toLowerCase() === clean
      ) ?? null
    );
  }

  loadContext(idOrSlug: string, threadId?: string): InvestorContext | null {
    const profile = this.findByIdOrSlug(idOrSlug);
    if (!profile) return null;

    const dir = path.join(this.investorsRoot, profile.slug);
    const globalRules = readIfExists(path.join(this.investorsRoot, "RULES.md"));
    const investorProfileMarkdown = readIfExists(path.join(dir, "investor_profile.md"));
    const skillsMarkdown = readIfExists(path.join(dir, "skills.md"));
    const preferencesMarkdown = readIfExists(path.join(dir, "preferences.md"));
    const goalsMarkdown = readIfExists(path.join(dir, "goals.md"));

    return {
      profile,
      cashFlow: this.suitability.computeCashFlow(profile),
      globalRules,
      investorProfileMarkdown,
      skillsMarkdown,
      preferencesMarkdown,
      goalsMarkdown,
      livingMemoryMarkdown: this.memoryStore.readLivingMemory(profile.slug),
      periodLogMarkdown: this.memoryStore.readPeriodLog(profile.slug),
      sessionNotesMarkdown: threadId
        ? this.memoryStore.readSessionNotes(profile.slug, threadId)
        : "",
      files: this.listFiles(profile.slug),
    };
  }

  private listFiles(slug: string): InvestorWorkspaceFile[] {
    const files: InvestorWorkspaceFile[] = [];
    const scan = (root: string, prefix: string, defaultKind: InvestorWorkspaceFile["kind"]) => {
      if (!fs.existsSync(root)) return;
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const full = path.join(root, entry.name);
        const stat = fs.statSync(full);
        const kind: InvestorWorkspaceFile["kind"] =
          entry.name === "profile.json"
            ? "profile"
            : entry.name.endsWith(".md")
              ? defaultKind
              : "upload";
        files.push({
          name: entry.name,
          path: prefix ? `${prefix}/${entry.name}` : entry.name,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
          kind,
        });
      }
    };

    scan(path.join(this.investorsRoot, slug), "", "skills");
    scan(path.join(this.dataDir, "uploads", slug), "uploads", "upload");
    scan(path.join(this.dataDir, "research-history", slug), "research_history", "research");
    return files;
  }
}
