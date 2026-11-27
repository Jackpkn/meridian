import { NextRequest, NextResponse } from "next/server";
import { SubmitPromptSchema } from "@/core/domain/conversation";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await context.params;
  const role = resolveRequestRole(req);
  const parsed = SubmitPromptSchema.safeParse(await req.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message },
      { status: 400 }
    );
  }

  const { conversations, orchestrator } = getContainer();
  const thread = conversations.getThread(threadId);
  if (!thread) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  try {
    const result = await orchestrator.submitPrompt({
      investorId: thread.investorId,
      threadId,
      text: parsed.data.text,
      role,
    });
    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to start run";
    const status = msg.startsWith("FORBIDDEN")
      ? 403
      : msg.startsWith("THREAD_LOCKED")
        ? 409
        : 400;
    return NextResponse.json({ error: "RUN_ERROR", message: msg }, { status });
  }
}
