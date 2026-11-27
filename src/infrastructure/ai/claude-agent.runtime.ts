import Anthropic from "@anthropic-ai/sdk";
import type {
  AgentRunInput,
  AgentRuntimeEvent,
  AgentRuntimePort,
  ScopedTool,
} from "@/core/ports/agent";

const DEFAULT_CLAUDE_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
const MAX_TOOL_ROUNDS = 4;

/**
 * Standard Anthropic Claude streaming runtime implementing `AgentRuntimePort`.
 * Supports multi-round scoped tool execution with real streaming deltas.
 */
export class ClaudeAgentRuntime implements AgentRuntimePort {
  readonly providerName = "Anthropic Claude";
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async *streamTurn(input: AgentRunInput): AsyncIterable<AgentRuntimeEvent> {
    const toolMap = new Map<string, ScopedTool>(
      input.tools.map((t) => [t.name, t])
    );

    const claudeTools: Anthropic.Tool[] = input.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
    }));

    const messages: Anthropic.MessageParam[] = [
      ...input.history.map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: input.prompt },
    ];

    let accumulatedText = "";

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (input.signal?.aborted) return;

      const stream = this.client.messages.stream(
        {
          model: DEFAULT_CLAUDE_MODEL,
          max_tokens: 4096,
          system: input.systemPrompt,
          tools: claudeTools.length > 0 ? claudeTools : undefined,
          messages,
        },
        { signal: input.signal }
      );

      for await (const event of stream) {
        if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta"
        ) {
          accumulatedText += event.delta.text;
          yield { type: "text_delta", text: event.delta.text };
        }
      }

      const finalMsg = await stream.finalMessage();
      const toolUses = finalMsg.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
      );

      if (toolUses.length === 0 || finalMsg.stop_reason !== "tool_use") {
        yield { type: "completed", fullText: accumulatedText };
        return;
      }

      messages.push({ role: "assistant", content: finalMsg.content });

      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const call of toolUses) {
        const tool = toolMap.get(call.name);
        const start = Date.now();
        const args = (call.input as Record<string, unknown>) ?? {};
        let result: unknown;
        let isError = false;

        try {
          if (!tool) throw new Error(`Unknown tool: ${call.name}`);
          result = await tool.execute(args);
        } catch (err) {
          isError = true;
          result = {
            error: err instanceof Error ? err.message : "Tool execution failed",
          };
        }

        const durationMs = Math.max(1, Date.now() - start);
        yield {
          type: "tool_result",
          toolName: call.name,
          category: tool?.category ?? "market_data",
          args,
          result,
          durationMs,
        };

        toolResults.push({
          type: "tool_result",
          tool_use_id: call.id,
          is_error: isError,
          content: JSON.stringify(result),
        });
      }

      messages.push({ role: "user", content: toolResults });
    }

    yield { type: "completed", fullText: accumulatedText };
  }
}
