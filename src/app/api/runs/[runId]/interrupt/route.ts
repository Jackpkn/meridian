import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;
  const role = resolveRequestRole(req);
  const body = (await req.json().catch(() => ({}))) as { threadId?: string };

  if (!body.threadId) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "threadId is required." },
      { status: 400 }
    );
  }

  const { orchestrator } = getContainer();
  orchestrator.interruptRun(runId, body.threadId, role);
  return NextResponse.json({ interrupted: true, runId });
}
