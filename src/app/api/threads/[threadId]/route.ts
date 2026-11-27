import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await context.params;
  const { conversations, investors, runtime } = getContainer();
  const thread = conversations.getThread(threadId);
  if (!thread) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }
  const invContext = investors.loadContext(thread.investorId, threadId);
  if (!invContext) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({
    thread,
    context: invContext,
    messages: conversations.listMessages(threadId),
    toolExecutions: conversations.listToolExecutions(threadId),
    approvals: conversations.listApprovals(threadId),
    runtimeProvider: runtime.providerName,
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const { threadId } = await context.params;
  const body = (await req.json()) as { title?: string; pinned?: boolean };
  const { conversations } = getContainer();
  const updated = conversations.updateThread(threadId, {
    ...(typeof body.title === "string" ? { title: body.title.trim() } : {}),
    ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
  });

  if (!updated) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }
  return NextResponse.json({ thread: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const { threadId } = await context.params;
  const { conversations } = getContainer();
  const existing = conversations.getThread(threadId);
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }
  conversations.deleteThread(threadId);
  const remaining = conversations.listThreads(existing.investorId);
  return NextResponse.json({
    deleted: true,
    nextThreadId: remaining[0]?.id ?? null,
  });
}
