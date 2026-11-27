import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const { investorId } = await context.params;
  const { investors, conversations } = getContainer();
  const invContext = investors.loadContext(investorId);

  if (!invContext) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: `Investor '${investorId}' not found.` },
      { status: 404 }
    );
  }

  return NextResponse.json({
    context: invContext,
    threads: conversations.listThreads(invContext.profile.investorId),
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role is read-only." },
      { status: 403 }
    );
  }

  const { investorId } = await context.params;
  const { investors, memory, conversations } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);
  if (!profile) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const body = (await req.json()) as { livingMemoryMarkdown?: string };
  if (typeof body.livingMemoryMarkdown === "string") {
    memory.writeLivingMemory(profile.slug, body.livingMemoryMarkdown);
    conversations.appendAudit({
      id: `aud_${Date.now()}`,
      actorRole: role,
      investorId: profile.investorId,
      investorName: profile.displayName,
      action: "memory.updated",
      category: "memory",
      metadata: { bytes: body.livingMemoryMarkdown.length },
      createdAt: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    context: investors.loadContext(profile.investorId),
  });
}
