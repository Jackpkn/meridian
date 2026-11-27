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
  _req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;
  const { locks } = getContainer();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (payload: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        controller.close();
      };

      const existing = locks.getEvents(runId);
      for (const evt of existing) {
        send(evt);
        if (TERMINAL_TYPES.has(evt.type)) {
          closed = true;
          controller.close();
          return;
        }
      }

      const unsubscribe = locks.subscribe(runId, (evt) => {
        send(evt);
        if (TERMINAL_TYPES.has(evt.type)) finish();
      });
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
