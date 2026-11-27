import { describe, expect, it } from "vitest";
import {
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_VERTEX_LOCATION,
  DEFAULT_VERTEX_PROJECT,
  GeminiAgentRuntime,
  sanitizeForVertexStruct,
  toGeminiFunctionDeclarations,
} from "../gemini-agent.runtime";
import type { ScopedTool } from "@/core/ports/agent";

describe("GeminiAgentRuntime (Vertex AI aisre-509712 + Gemini 4 Argon/Neon)", () => {
  it("defaults to Vertex AI aisre-509712 (global) with gemini-4-argon and supports gemini-4-neon override", () => {
    const defaultRuntime = new GeminiAgentRuntime();
    expect(defaultRuntime.vertexProject).toBe(DEFAULT_VERTEX_PROJECT);
    expect(defaultRuntime.vertexProject).toBe("aisre-509712");
    expect(defaultRuntime.vertexLocation).toBe(DEFAULT_VERTEX_LOCATION);
    expect(defaultRuntime.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(defaultRuntime.fallbackModel).toBe(DEFAULT_FALLBACK_MODEL);
    expect(defaultRuntime.providerName).toContain("aisre-509712");

    const neonRuntime = new GeminiAgentRuntime({ model: "gemini-4-neon" });
    expect(neonRuntime.model).toBe("gemini-4-neon");
    expect(neonRuntime.providerName).toContain("gemini-4-neon");
  });

  it("maps ScopedTool JSON schemas cleanly to Gemini FunctionDeclarations", () => {
    const sampleTool: ScopedTool = {
      name: "fetch_market_price_window",
      category: "market_data",
      description: "Fetch live OHLCV window",
      inputSchema: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Ticker symbol" },
        },
        required: ["symbol"],
      },
      async execute() {
        return {};
      },
    };

    const decls = toGeminiFunctionDeclarations([sampleTool]);
    expect(decls).toHaveLength(1);
    expect(decls[0].name).toBe("fetch_market_price_window");
    expect(decls[0].parametersJsonSchema).toEqual(sampleTool.inputSchema);
  });

  it("sanitizes undefined fields and empty arrays for Vertex AI protobuf Struct responses", () => {
    const cleaned = sanitizeForVertexStruct({
      ok: true,
      emptyArr: [],
      missing: undefined,
      nested: { keep: "yes", dropArr: [] },
    }) as Record<string, unknown>;

    expect(cleaned.ok).toBe(true);
    expect("emptyArr" in cleaned).toBe(false);
    expect("missing" in cleaned).toBe(false);
    expect(cleaned.nested).toEqual({ keep: "yes" });
  });
});
