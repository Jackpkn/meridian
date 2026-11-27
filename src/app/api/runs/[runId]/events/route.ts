import { NextRequest } from "next/server";
import { getContainer } from "@/infrastructure/container";

export const dynamic = "force-dynamic";

const TERMINAL_TYPES = new Set([
  "run.completed",
  "run.failed",
  "run.interrupted",
  "approval.requested",
]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;
  const { locks } = getContainer();
  const encoder = new TextEncoder();

  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        req.signal.removeEventListener("abort", cleanup);
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // Controller already closed or errored
        }
      };
      cleanupFn = cleanup;

      const send = (payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          cleanup();
        }
      };

      req.signal.addEventListener("abort", cleanup, { once: true });

      const existing = locks.getEvents(runId);
      for (const evt of existing) {
        send(evt);
        if (TERMINAL_TYPES.has(evt.type)) {
          cleanup();
          return;
        }
      }

      if (closed) return;

      unsubscribe = locks.subscribe(runId, (evt) => {
        send(evt);
        if (TERMINAL_TYPES.has(evt.type)) cleanup();
      });
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
