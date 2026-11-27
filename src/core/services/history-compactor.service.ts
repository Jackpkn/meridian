import type { ChatMessage } from "../domain/conversation";
import type { AgentTurnMessage } from "../ports/agent";

/**
 * Keeps recent turns verbatim while compacting older verbose turns to prevent context rot.
 */
export class HistoryCompactorService {
  compact(
    messages: ChatMessage[],
    recentVerbatim = 6,
    maxOlderChars = 900
  ): AgentTurnMessage[] {
    const turns = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );

    const cutoff = Math.max(0, turns.length - recentVerbatim);

    return turns.map((msg, idx) => {
      const clean = msg.content.trim();
      if (idx < cutoff && clean.length > maxOlderChars) {
        const head = clean.slice(0, Math.floor(maxOlderChars * 0.65)).trimEnd();
        const tail = clean.slice(-Math.floor(maxOlderChars * 0.25)).trimStart();
        return {
          role: msg.role as "user" | "assistant",
          content: `${head}\n\n[... earlier analysis compacted ...]\n\n${tail}`,
        };
      }
      return {
        role: msg.role as "user" | "assistant",
        content: clean,
      };
    });
  }

  compactToolPayload(payload: unknown, maxChars = 14_000): unknown {
    try {
      const serialized = JSON.stringify(payload);
      if (!serialized || serialized.length <= maxChars) return payload;
      return {
        compactedPreview: serialized.slice(0, maxChars),
        truncatedChars: serialized.length - maxChars,
      };
    } catch {
      return payload;
    }
  }
}
