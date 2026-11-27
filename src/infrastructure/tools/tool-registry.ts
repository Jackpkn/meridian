import type { ScopedTool, ToolRegistryPort } from "@/core/ports/agent";
import type {
  InvestorRepositoryPort,
  MemoryStorePort,
} from "@/core/ports/repositories";
import { SuitabilityService } from "@/core/services/suitability.service";
import { createInvestorMemoryTool } from "./investor-memory.tool";
import { createInvestorProfileTool } from "./investor-profile.tool";
import { createSourceAuditTool } from "./source-audit.tool";

export type ToolFactory = (investorId: string) => ScopedTool;

/**
 * Open/Closed Tool Registry: register additional market-data, quant, or graph tools
 * via `registerFactory()` without editing orchestrator or route code.
 */
export class InvestorToolRegistry implements ToolRegistryPort {
  private readonly extraFactories: ToolFactory[] = [];

  constructor(
    private readonly investors: InvestorRepositoryPort,
    private readonly memory: MemoryStorePort,
    private readonly suitability: SuitabilityService
  ) {}

  registerFactory(factory: ToolFactory): void {
    this.extraFactories.push(factory);
  }

  getToolsForInvestor(investorIdOrSlug: string): ScopedTool[] {
    const tools: ScopedTool[] = [
      createInvestorProfileTool(investorIdOrSlug, this.investors, this.suitability),
      createInvestorMemoryTool(investorIdOrSlug, this.investors, this.memory),
      createSourceAuditTool(),
    ];

    for (const factory of this.extraFactories) {
      tools.push(factory(investorIdOrSlug));
    }
    return tools;
  }
}
