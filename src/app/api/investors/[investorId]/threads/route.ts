import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot create threads." },
      { status: 403 }
    );
  }

  const { investorId } = await context.params;
  const { investors, conversations } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);
  if (!profile) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as { title?: string };
  const thread = conversations.createThread(
    profile.investorId,
    body.title || "New research session"
  );

  return NextResponse.json({ thread }, { status: 201 });
}
