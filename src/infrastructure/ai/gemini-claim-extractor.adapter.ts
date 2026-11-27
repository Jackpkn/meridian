import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { AuditedLineage } from "@/core/domain/market";

export const StructuredClaimSchema = z.object({
  lineageId: z.string(),
  entity: z.string(),
  event: z.string(),
  claim: z.string(),
  event_time: z.string().nullable(),
  source_type: z.enum(["primary_official", "wire_news", "filing", "opinion"]),
  claim_type: z.enum(["reported_fact", "policy_action", "market_flow", "forecast_opinion"]),
  evidence_span: z.string(),
  extraction_confidence: z.number().min(0).max(1),
});

export type StructuredClaim = z.infer<typeof StructuredClaimSchema>;

const ResponseSchema = z.object({
  claims: z.array(StructuredClaimSchema),
});

/**
 * Fast structured JSON claim extractor powered by Gemini Flash on Vertex AI (`aisre-509712`).
 * Extracts atomic claims with exact supporting evidence spans from deduplicated lineages
 * (keeping flagship `gemini-4-argon` / `gemini-4-neon` focused on synthesis & reasoning).
 */
export class GeminiClaimExtractorAdapter {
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
      process.env.AI_EXTRACTOR_MODEL?.trim() ||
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

  async extractFromLineages(
    lineages: AuditedLineage[],
    signal?: AbortSignal
  ): Promise<StructuredClaim[]> {
    if (lineages.length === 0) return [];
    const batch = lineages.slice(0, 12).map((l) => ({
      lineageId: l.lineageId,
      authority: l.authority,
      publishedAt: l.publishedAt,
      title: l.title,
      excerpt: l.excerpt,
    }));

    const prompt = [
      "Extract atomic, individually verifiable financial claims from each deduplicated source lineage below.",
      "Do NOT invent facts. `evidence_span` MUST be a direct quote from the provided title or excerpt.",
      "`extraction_confidence` measures extraction clarity only (0..1), NOT truth of the claim.",
      "Return strictly JSON matching: { \"claims\": [{ \"lineageId\", \"entity\", \"event\", \"claim\", \"event_time\", \"source_type\", \"claim_type\", \"evidence_span\", \"extraction_confidence\" }] }.",
      "",
      JSON.stringify(batch),
    ].join("\n");

    const res = await this.ai.models.generateContent({
      model: this.model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        abortSignal: signal,
      },
    });

    const rawText = (res.text || "").trim();
    const parsed = ResponseSchema.safeParse(JSON.parse(rawText));
    return parsed.success ? parsed.data.claims : [];
  }
}
