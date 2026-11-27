import type { InvestorContext } from "../domain/investor";
import type { ResearchDecision } from "../domain/knowledge-loop";

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function selectRelevantSections(markdown: string, queryTokens: string[], maxChars: number): string {
  const trimmed = markdown.trim();
  if (!trimmed || trimmed.length <= maxChars || queryTokens.length === 0) {
    return trimmed.slice(0, maxChars);
  }
  const sections = trimmed.split(/(?=^##\s+)/m).filter(Boolean);
  if (sections.length <= 1) return trimmed.slice(0, maxChars);

  const scored = sections.map((sec, idx) => {
    const lower = sec.toLowerCase();
    const hits = queryTokens.filter((t) => lower.includes(t)).length;
    // Always preserve top header/overview section
    const baseBonus = idx === 0 ? 10 : 0;
    return { sec, score: hits * 3 + baseBonus };
  });
  scored.sort((a, b) => b.score - a.score);

  let out = "";
  for (const item of scored) {
    if (out.length + item.sec.length > maxChars && out.length > 0) break;
    out += (out ? "\n\n" : "") + item.sec.trim();
  }
  return out;
}

/**
 * Dynamically selects only the context sections and past research_history decisions
 * relevant to the active user prompt (keeping token context sharp and low-noise).
 */
export class DynamicContextLoaderService {
  selectContext(params: {
    context: InvestorContext;
    userPrompt: string;
    pastDecisions: ResearchDecision[];
  }): {
    relevantSkills: string;
    relevantMemory: string;
    relevantDecisionsSummary: string;
  } {
    const tokens = tokenize(params.userPrompt);
    const relevantSkills = selectRelevantSections(
      params.context.skillsMarkdown,
      tokens,
      2400
    );
    const relevantMemory = selectRelevantSections(
      params.context.livingMemoryMarkdown,
      tokens,
      1600
    );

    const rankedDecisions = params.pastDecisions
      .map((d) => {
        const hay = `${d.symbol} ${d.thesis} ${d.keyDrivers.join(" ")}`.toLowerCase();
        const hits = tokens.filter((t) => hay.includes(t)).length;
        return { d, score: hits * 4 + (d.outcomeStatus !== "open" ? 1 : 0) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const relevantDecisionsSummary =
      rankedDecisions.length > 0
        ? rankedDecisions
            .map(
              ({ d }) =>
                `- [${d.createdAt.slice(0, 10)}] ${d.symbol} (${d.action}, conf ${Math.round(d.confidence * 100)}%, entry $${d.entryPrice}) -> ${d.outcomeStatus}${d.realizedReturnPct !== null ? ` (${d.realizedReturnPct}%)` : ""}: ${d.thesis}`
            )
            .join("\n")
        : "";

    return { relevantSkills, relevantMemory, relevantDecisionsSummary };
  }
}
