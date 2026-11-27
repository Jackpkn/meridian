import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type Part,
} from "@google/genai";
import type {
  AgentRunInput,
  AgentRuntimeEvent,
  AgentRuntimePort,
  ScopedTool,
} from "@/core/ports/agent";

export const DEFAULT_GEMINI_MODEL = "gemini-4-argon";
export const DEFAULT_FALLBACK_MODEL = "gemini-3-flash-preview";
export const DEFAULT_VERTEX_PROJECT = "aisre-509712";
export const DEFAULT_VERTEX_LOCATION = "global";
const MAX_TOOL_ROUNDS = 10;

function parseThoughtPart(raw: string): { summary: string; detail?: string } {
  const cleaned = raw.trim();
  const boldMatch = cleaned.match(/^\*\*([^*]+)\*\*\s*([\s\S]*)$/);
  if (boldMatch) {
    const title = boldMatch[1].trim();
    const body = boldMatch[2].trim();
    return { summary: title, detail: body || undefined };
  }
  const firstSentence = cleaned.split(/(?<=[.!?])\s+/)[0] || cleaned;
  return {
    summary: firstSentence,
    detail: cleaned.length > firstSentence.length ? cleaned : undefined,
  };
}

export interface GeminiRuntimeConfig {
  apiKey?: string;
  useVertexAi?: boolean;
  vertexProject?: string;
  vertexLocation?: string;
  model?: string;
  fallbackModel?: string;
}

function resolveThinkingLevel(): ThinkingLevel {
  const raw = (process.env.GEMINI_THINKING_LEVEL || "MEDIUM").toUpperCase();
  if (raw === "MINIMAL") return ThinkingLevel.MINIMAL;
  if (raw === "LOW") return ThinkingLevel.LOW;
  if (raw === "HIGH") return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

export function toGeminiFunctionDeclarations(
  tools: ScopedTool[]
): FunctionDeclaration[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.inputSchema,
  }));
}

/**
 * Recursively removes `undefined` fields and empty arrays `[]` that Vertex AI's
 * protobuf Struct serializer rejects inside `functionResponse.response`.
 */
export function sanitizeForVertexStruct(val: unknown): unknown {
  if (val === undefined || val === null) return null;
  if (Array.isArray(val)) {
    const cleaned = val
      .map((item) => sanitizeForVertexStruct(item))
      .filter((item) => item !== undefined);
    return cleaned.length > 0 ? cleaned : null;
  }
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      const child = sanitizeForVertexStruct(v);
      if (child !== undefined) out[k] = child;
    }
    return Object.keys(out).length > 0 ? out : { status: "empty" };
  }
  return val;
}

/**
 * Live Gemini 4 streaming runtime supporting Vertex AI (`aisre-509712`, location `global`)
 * and `GEMINI_API_KEY` with automatic backend + model failover (`gemini-4-argon` -> `gemini-3-flash-preview`).
 * Preserves full model parts (including `thoughtSignature`) across multi-round tool execution.
 */
export class GeminiAgentRuntime implements AgentRuntimePort {
  readonly model: string;
  readonly fallbackModel: string;
  readonly vertexProject: string;
  readonly vertexLocation: string;
  readonly providerName: string;
  private readonly primaryClient: GoogleGenAI;
  private readonly secondaryClient: GoogleGenAI | null;

  constructor(config: GeminiRuntimeConfig = {}) {
    this.model =
      config.model?.trim() ||
      process.env.AI_MODEL?.trim() ||
      process.env.GEMINI_MODEL?.trim() ||
      DEFAULT_GEMINI_MODEL;
    this.fallbackModel =
      config.fallbackModel?.trim() ||
      process.env.AI_FALLBACK_MODEL?.trim() ||
      process.env.GEMINI_FALLBACK_MODEL?.trim() ||
      DEFAULT_FALLBACK_MODEL;
    this.vertexProject =
      config.vertexProject?.trim() ||
      process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
      DEFAULT_VERTEX_PROJECT;
    this.vertexLocation =
      config.vertexLocation?.trim() ||
      process.env.GOOGLE_CLOUD_LOCATION?.trim() ||
      DEFAULT_VERTEX_LOCATION;

    const apiKey =
      config.apiKey?.trim() ||
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim();

    const preferVertex =
      config.useVertexAi ??
      (process.env.GOOGLE_GENAI_USE_VERTEXAI !== "false" || !apiKey);

    const vertexClient = new GoogleGenAI({
      vertexai: true,
      project: this.vertexProject,
      location: this.vertexLocation,
    });
    const apiKeyClient = apiKey ? new GoogleGenAI({ apiKey }) : null;

    if (preferVertex) {
      this.primaryClient = vertexClient;
      this.secondaryClient = apiKeyClient;
      this.providerName = `Vertex AI · ${this.vertexProject} (${this.model})`;
    } else {
      this.primaryClient = apiKeyClient!;
      this.secondaryClient = vertexClient;
      this.providerName = `Gemini API (${this.model})`;
    }
  }

  private async openStreamWithFailover(params: {
    contents: Content[];
    systemInstruction: string;
    declarations: FunctionDeclaration[];
    signal?: AbortSignal;
  }) {
    const models =
      this.model === this.fallbackModel
        ? [this.model]
        : [this.model, this.fallbackModel];
    const clients = this.secondaryClient
      ? [this.primaryClient, this.secondaryClient]
      : [this.primaryClient];

    let lastError: unknown;
    for (const client of clients) {
      for (const candidateModel of models) {
        try {
          const stream = await client.models.generateContentStream({
            model: candidateModel,
            contents: params.contents,
            config: {
              systemInstruction: params.systemInstruction,
              tools:
                params.declarations.length > 0
                  ? [{ functionDeclarations: params.declarations }]
                  : undefined,
              thinkingConfig: {
                includeThoughts: true,
                thinkingLevel: resolveThinkingLevel(),
              },
              abortSignal: params.signal,
            },
          });
          return { stream, activeModel: candidateModel };
        } catch (err) {
          lastError = err;
        }
      }
    }
    throw lastError;
  }

  async *streamTurn(input: AgentRunInput): AsyncIterable<AgentRuntimeEvent> {
    const toolMap = new Map<string, ScopedTool>(
      input.tools.map((t) => [t.name, t])
    );
    const declarations = toGeminiFunctionDeclarations(input.tools);

    let contents: Content[];
    if (input.resumeApproval) {
      const { checkpoint, responsePayload } = input.resumeApproval;
      const sanitizedDecision = sanitizeForVertexStruct(
        responsePayload
      ) as Record<string, unknown>;
      const resumeParts: Part[] = [
        ...(checkpoint.siblingResponseParts as Part[]),
        {
          functionResponse: {
            ...(checkpoint.pendingCall.id
              ? { id: checkpoint.pendingCall.id }
              : {}),
            name: checkpoint.pendingCall.name,
            response: sanitizedDecision,
          },
        },
      ];
      contents = [
        ...(JSON.parse(JSON.stringify(checkpoint.contents)) as Content[]),
        { role: "user", parts: resumeParts },
      ];
    } else {
      contents = [
        ...input.history.map((h) => ({
          role: h.role === "assistant" ? "model" : "user",
          parts: [{ text: h.content }],
        })),
        { role: "user", parts: [{ text: input.prompt }] },
      ];
    }

    let accumulatedText = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (input.signal?.aborted) return;

      const isFinalSynthesisRound = round === MAX_TOOL_ROUNDS - 1;
      const roundContents: Content[] = isFinalSynthesisRound
        ? [
            ...contents,
            {
              role: "user",
              parts: [
                {
                  text: "You have gathered sufficient live evidence above. Synthesize your complete institutional analysis and investor-specific Recommendation Card now without calling additional tools.",
                },
              ],
            },
          ]
        : contents;

      const { stream } = await this.openStreamWithFailover({
        contents: roundContents,
        systemInstruction: input.systemPrompt,
        declarations: isFinalSynthesisRound ? [] : declarations,
        signal: input.signal,
      });

      const modelParts: Part[] = [];
      const pendingCalls: Array<{
        id?: string;
        name: string;
        args: Record<string, unknown>;
      }> = [];
      let roundThoughtBuffer = "";
      let thoughtFinalized = false;

      const flushFinalThought = (): AgentRuntimeEvent | null => {
        if (thoughtFinalized || !roundThoughtBuffer.trim()) return null;
        thoughtFinalized = true;
        const parsed = parseThoughtPart(roundThoughtBuffer);
        return {
          type: "thinking",
          round,
          summary: parsed.summary,
          detail: parsed.detail,
          isFinal: true,
        };
      };

      for await (const chunk of stream) {
        if (input.signal?.aborted) return;
        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          modelParts.push(part);
          if (part.thought && part.text) {
            roundThoughtBuffer += part.text;
            const parsedThought = parseThoughtPart(roundThoughtBuffer);
            yield {
              type: "thinking",
              round,
              summary: parsedThought.summary,
              detail: parsedThought.detail,
              isFinal: false,
            };
          } else if (part.text) {
            const finalEvt = flushFinalThought();
            if (finalEvt) yield finalEvt;
            accumulatedText += part.text;
            yield { type: "text_delta", text: part.text };
          }
          if (part.functionCall?.name) {
            pendingCalls.push({
              id: part.functionCall.id,
              name: part.functionCall.name,
              args: (part.functionCall.args as Record<string, unknown>) ?? {},
            });
          }
        }
      }

      const finalThoughtEvt = flushFinalThought();
      if (finalThoughtEvt) yield finalThoughtEvt;

      if (pendingCalls.length === 0) {
        yield { type: "completed", fullText: accumulatedText };
        return;
      }

      // Preserve exact model parts (including thoughtSignature) for Gemini 4 continuity
      contents.push({ role: "model", parts: modelParts });

      const responseParts: Part[] = [];
      let interceptedApproval:
        | {
            callId: string;
            call: (typeof pendingCalls)[number];
            category: ScopedTool["category"];
          }
        | null = null;

      for (let callIdx = 0; callIdx < pendingCalls.length; callIdx++) {
        const call = pendingCalls[callIdx];
        const callId = call.id || `call_${round}_${callIdx}_${Date.now()}`;
        const tool = toolMap.get(call.name);
        const category = tool?.category ?? "market_data";

        // Official Gemini HITL pattern: intercept sensitive tool calls BEFORE executing
        if (tool?.requiresApproval) {
          if (!interceptedApproval) {
            interceptedApproval = { callId, call, category };
            continue;
          }
          // If Gemini emitted a second approval call in the same batch, defer it cleanly
          // so every functionCall has a 1:1 matching functionResponse upon resume.
          responseParts.push({
            functionResponse: {
              ...(call.id ? { id: call.id } : {}),
              name: call.name,
              response: {
                status: "deferred_pending_first_approval",
                message:
                  "Wait for the investor's decision on the first staged action before proposing another.",
              },
            },
          });
          continue;
        }

        yield {
          type: "tool_start",
          callId,
          toolName: call.name,
          category,
          args: call.args,
        };

        const start = Date.now();
        let rawResult: unknown;

        try {
          if (!tool) throw new Error(`Unknown tool: ${call.name}`);
          rawResult = await tool.execute(call.args);
        } catch (err) {
          rawResult = {
            error: err instanceof Error ? err.message : "Tool execution failed",
          };
        }

        const durationMs = Math.max(1, Date.now() - start);
        yield {
          type: "tool_result",
          callId,
          toolName: call.name,
          category,
          args: call.args,
          result: rawResult,
          durationMs,
        };

        const sanitized = sanitizeForVertexStruct(
          rawResult && typeof rawResult === "object"
            ? rawResult
            : { output: String(rawResult ?? "ok") }
        ) as Record<string, unknown>;

        responseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: sanitized,
          },
        });
      }

      // Pause cleanly and hand exact checkpoint (with thoughtSignature + functionCall.id) to orchestrator
      if (interceptedApproval) {
        yield {
          type: "approval_required",
          callId: interceptedApproval.callId,
          toolName: interceptedApproval.call.name,
          category: interceptedApproval.category,
          args: interceptedApproval.call.args,
          checkpoint: {
            contents: JSON.parse(JSON.stringify(contents)) as unknown[],
            pendingCall: {
              id: interceptedApproval.call.id,
              name: interceptedApproval.call.name,
              args: interceptedApproval.call.args,
            },
            siblingResponseParts: JSON.parse(
              JSON.stringify(responseParts)
            ) as unknown[],
          },
        };
        return;
      }

      contents.push({ role: "user", parts: responseParts });
    }

    yield { type: "completed", fullText: accumulatedText };
  }
}
