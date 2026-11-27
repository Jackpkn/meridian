import { GoogleGenAI } from "@google/genai";
import type { InvestorProfile } from "@/core/domain/investor";
import { CriticReviewSchema, type CriticReview } from "@/core/domain/verification";

/**
 * Fast Adversarial Devil's Advocate Critic (`gemini-3-flash-preview` on Vertex AI `aisre-509712`).
 * Audits substantive draft investment memos to surface the bear case, blind spots,
 * unexplained residuals, and explicit invalidation triggers before an investor acts.
 */
export class DevilAdvocateCriticAdapter {
  private readonly ai: GoogleGenAI;
  private readonly model: string;

  constructor(options?: {
    model?: string;
    vertexProject?: string;
    vertexLocation?: string;
    apiKey?: string;
  }) {
    this.model =
      options?.model?.trim() ||
      process.env.AI_CRITIC_MODEL?.trim() ||
      "gemini-3-flash-preview";

    const apiKey = options?.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    const useVertex = process.env.GOOGLE_GENAI_USE_VERTEXAI !== "false" || !apiKey;

    this.ai = useVertex
      ? new GoogleGenAI({
          vertexai: true,
          project:
            options?.vertexProject?.trim() ||
            process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
            "aisre-509712",
          location:
            options?.vertexLocation?.trim() ||
            process.env.GOOGLE_CLOUD_LOCATION?.trim() ||
            "global",
        })
      : new GoogleGenAI({ apiKey: apiKey! });
  }

  async review(params: {
    userPrompt: string;
    draftAnswer: string;
    profile: InvestorProfile;
    unverifiedClaims: string[];
    dataWarnings: string[];
    signal?: AbortSignal;
  }): Promise<CriticReview | null> {
    if (process.env.MERIDIAN_ENABLE_CRITIC === "false") return null;
    if (params.draftAnswer.trim().length < 300) return null;

    const prompt = [
      "You are an independent Risk Committee Devil's Advocate auditing an AI wealth manager's draft response.",
      "Your ONLY job is to stress-test the draft for blind spots, correlation-vs-causation leaps, ignored residuals, or investor-constraint risks.",
      "Return strictly valid JSON: { \"verdict\": \"sound\"|\"caution\"|\"overstated\", \"bearCase\": \"1-2 sentences strongest counter-argument\", \"blindSpots\": [\"short bullet\"], \"invalidationTrigger\": \"exact measurable trigger that proves this view wrong\", \"constraintCheckPassed\": true|false }.",
      "",
      `Investor: ${params.profile.displayName} | Risk: ${params.profile.riskProfile} | Exclusions: ${params.profile.constraints.exclusions.join(", ") || "None"} | Caps: Stock ${params.profile.constraints.maxSingleStockPct}%, Commodities ${params.profile.constraints.maxCommoditiesPct}%, Crypto ${params.profile.constraints.maxCryptoPct}%`,
      `Unverified numbers flagged: ${params.unverifiedClaims.join(", ") || "None"}`,
      `Data quality warnings: ${params.dataWarnings.join(" | ") || "None"}`,
      `User Question: ${params.userPrompt.slice(0, 400)}`,
      `Draft Answer:\n${params.draftAnswer.slice(0, 3000)}`,
    ].join("\n");

    try {
      const res = await this.ai.models.generateContent({
        model: this.model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          abortSignal: params.signal,
        },
      });
      const parsed = CriticReviewSchema.safeParse(JSON.parse((res.text || "").trim()));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
