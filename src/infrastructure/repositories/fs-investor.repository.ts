import * as fs from "node:fs";
import * as path from "node:path";
import {
  CreateInvestorInputSchema,
  InvestorProfileSchema,
  type CreateInvestorInput,
  type InvestorContext,
  type InvestorProfile,
  type InvestorWorkspaceFile,
} from "@/core/domain/investor";
import type {
  InvestorRepositoryPort,
  MemoryStorePort,
} from "@/core/ports/repositories";
import { recalculatePortfolioWeights } from "@/core/services/paper-execution.service";
import { SuitabilityService } from "@/core/services/suitability.service";
import type { PostgresSyncBridge } from "@/infrastructure/db/postgres-sync.bridge";

function readIfExists(filePath: string): string {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
}

function toSlug(displayName: string): string {
  const base = displayName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || `investor-${Date.now()}`;
}

export class FsInvestorRepository implements InvestorRepositoryPort {
  constructor(
    private readonly investorsRoot: string,
    private readonly dataDir: string,
    private readonly memoryStore: MemoryStorePort,
    private readonly suitability: SuitabilityService,
    private readonly pgSync?: PostgresSyncBridge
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

  saveProfile(profile: InvestorProfile): InvestorProfile {
    const normalized = recalculatePortfolioWeights(InvestorProfileSchema.parse(profile));
    const dir = path.join(this.investorsRoot, normalized.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "profile.json"),
      `${JSON.stringify(normalized, null, 2)}\n`,
      "utf8"
    );
    const skillsMd = readIfExists(path.join(dir, "skills.md"));
    this.pgSync?.syncInvestor(normalized, skillsMd);
    return normalized;
  }

  createInvestor(rawInput: CreateInvestorInput): InvestorProfile {
    const input = CreateInvestorInputSchema.parse(rawInput);
    const baseSlug = toSlug(input.displayName);
    let slug = baseSlug;
    let suffix = 2;
    while (fs.existsSync(path.join(this.investorsRoot, slug, "profile.json"))) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const investorId = `inv_${slug.replace(/-/g, "_")}`;
    const today = new Date().toISOString().slice(0, 10);

    const holdings = input.holdings.map((h) => ({
      symbol: h.symbol.trim().toUpperCase(),
      name: h.name.trim(),
      assetClass: h.assetClass.trim(),
      marketValue: Number(h.marketValue.toFixed(2)),
      weightPct: 0,
      ...(typeof h.shares === "number" ? { shares: h.shares } : {}),
      ...(typeof h.costBasisUsd === "number" ? { costBasisUsd: h.costBasisUsd } : {}),
      ...(h.acquiredAt ? { acquiredAt: h.acquiredAt } : {}),
      ...(typeof h.expenseRatioBps === "number" ? { expenseRatioBps: h.expenseRatioBps } : {}),
    }));

    const hasCashRow = holdings.some((h) => h.symbol === "CASH");
    if (!hasCashRow && input.liquidCash > 0) {
      holdings.push({
        symbol: "CASH",
        name: "Liquid Cash Reserve",
        assetClass: "Cash",
        marketValue: Number(input.liquidCash.toFixed(2)),
        weightPct: 0,
      });
    }

    const draft: InvestorProfile = {
      investorId,
      slug,
      displayName: input.displayName.trim(),
      mandate: input.mandate.trim(),
      jurisdiction: input.jurisdiction.trim(),
      baseCurrency: input.baseCurrency.trim().toUpperCase(),
      asOf: today,
      riskProfile: input.riskProfile.trim(),
      horizon: input.horizon.trim(),
      income: {
        monthlyNetIncome: input.monthlyNetIncome,
        sources: [
          {
            label: "Primary Net Monthly Income",
            monthlyAmount: input.monthlyNetIncome,
            stability: "high",
          },
        ],
      },
      outflows: {
        essentialLiving: input.essentialLiving,
        debtAndMortgage: input.debtAndMortgage,
        householdAndEducation: input.householdAndEducation,
        recurringSubscriptions: input.recurringSubscriptions,
        plannedGoalSavings: input.plannedGoalSavings,
      },
      liabilities: input.liabilities,
      portfolio: {
        totalValue: 0,
        liquidCash: input.liquidCash,
        holdings,
      },
      constraints: input.constraints,
      taxProfile: input.taxProfile ?? {
        filingJurisdiction: input.jurisdiction.trim(),
        shortTermCapGainsPct: 32,
        longTermCapGainsPct: 15,
        recentLossSales: [],
      },
      nextReviewTrigger: input.nextReviewTrigger.trim(),
    };

    const saved = this.saveProfile(draft);
    const cashFlow = this.suitability.computeCashFlow(saved);
    const dir = path.join(this.investorsRoot, saved.slug);

    const profileMd = [
      `# ${saved.displayName} — Investor Profile`,
      "",
      `- **Mandate:** ${saved.mandate}`,
      `- **Risk Profile:** ${saved.riskProfile}`,
      `- **Horizon:** ${saved.horizon}`,
      `- **Jurisdiction / Currency:** ${saved.jurisdiction} (${saved.baseCurrency})`,
      `- **Monthly Net Income:** $${cashFlow.monthlyNetIncome.toLocaleString("en-US")} | **Essential Outflows:** $${cashFlow.essentialMonthlyOutflows.toLocaleString("en-US")} | **Investable Surplus:** $${cashFlow.monthlyInvestableSurplus.toLocaleString("en-US")}/mo`,
      `- **Emergency Runway:** ${cashFlow.emergencyRunwayMonths} months vs. ${saved.constraints.minEmergencyRunwayMonths}-month floor`,
      `- **Tax Rates (Layer 9):** STCG ${saved.taxProfile?.shortTermCapGainsPct ?? 32}% · LTCG ${saved.taxProfile?.longTermCapGainsPct ?? 15}%`,
    ].join("\n");

    const skillsMd = [
      `# ${saved.displayName} — Investment Policy & Skills`,
      "",
      "## Hard Guardrails",
      `- Minimum Emergency Runway: ${saved.constraints.minEmergencyRunwayMonths} months`,
      `- Max Single-Stock Look-Through Cap: ${saved.constraints.maxSingleStockPct}%`,
      `- Max Commodities Cap: ${saved.constraints.maxCommoditiesPct}%`,
      `- Max Digital Assets Cap: ${saved.constraints.maxCryptoPct}%`,
      `- Hard Exclusions: ${saved.constraints.exclusions.length > 0 ? saved.constraints.exclusions.join(", ") : "None"}`,
      "",
      "## Review Trigger",
      `- ${saved.nextReviewTrigger}`,
      "",
      "## Decision Protocol",
      "- Apply Meridian's 5-gate sequential engine, ETF look-through concentration check, and Layer 9 tax/cost drag analysis before sizing any position.",
    ].join("\n");

    const preferencesMd = [
      `# ${saved.displayName} — Communication & Execution Preferences`,
      "",
      "- Prioritize verified primary sources and quantitative attribution over headlines.",
      "- Always surface downside risks, after-tax friction, and explicit invalidation triggers.",
      "- Require explicit human approval via `stage_portfolio_action` before updating the paper ledger or changing risk rules.",
    ].join("\n");

    const goalsMd = [
      `# ${saved.displayName} — Wealth Goals & Horizon`,
      "",
      input.goalsSummary?.trim()
        ? input.goalsSummary.trim()
        : `- Primary Objective (${saved.horizon}): ${saved.mandate}.`,
    ].join("\n");

    fs.writeFileSync(path.join(dir, "investor_profile.md"), `${profileMd}\n`, "utf8");
    fs.writeFileSync(path.join(dir, "skills.md"), `${skillsMd}\n`, "utf8");
    fs.writeFileSync(path.join(dir, "preferences.md"), `${preferencesMd}\n`, "utf8");
    fs.writeFileSync(path.join(dir, "goals.md"), `${goalsMd}\n`, "utf8");

    return saved;
  }

  deleteInvestor(idOrSlug: string): boolean {
    const profile = this.findByIdOrSlug(idOrSlug);
    if (!profile) return false;
    const rootResolved = path.resolve(this.investorsRoot);
    const targetDir = path.resolve(this.investorsRoot, profile.slug);
    if (!targetDir.startsWith(`${rootResolved}${path.sep}`)) {
      return false;
    }
    if (!fs.existsSync(targetDir)) return false;
    fs.rmSync(targetDir, { recursive: true, force: true });
    this.pgSync?.deleteInvestor(profile.investorId);
    return true;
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
