import { NextRequest, NextResponse } from "next/server";
import { InvestorProfileSchema } from "@/core/domain/investor";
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

  const body = (await req.json()) as {
    livingMemoryMarkdown?: string;
    profilePatch?: Record<string, unknown>;
  };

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

  if (body.profilePatch && typeof body.profilePatch === "object") {
    const merged = {
      ...profile,
      ...body.profilePatch,
      investorId: profile.investorId,
      slug: profile.slug,
    };
    const parsed = InvestorProfileSchema.safeParse(merged);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid portfolio update payload.",
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const updated = investors.saveProfile(parsed.data);
    memory.writeAuditManifest({
      investorSlug: profile.slug,
      action: "profile_updated",
      before: {
        totalValue: profile.portfolio.totalValue,
        liquidCash: profile.portfolio.liquidCash,
        nextReviewTrigger: profile.nextReviewTrigger,
        holdingsCount: profile.portfolio.holdings.length,
      },
      after: {
        totalValue: updated.portfolio.totalValue,
        liquidCash: updated.portfolio.liquidCash,
        nextReviewTrigger: updated.nextReviewTrigger,
        holdingsCount: updated.portfolio.holdings.length,
      },
    });
    conversations.appendAudit({
      id: `aud_${Date.now()}_prof`,
      actorRole: role,
      investorId: profile.investorId,
      investorName: updated.displayName,
      action: "profile.updated",
      category: "memory",
      metadata: {
        totalValue: updated.portfolio.totalValue,
        liquidCash: updated.portfolio.liquidCash,
      },
      createdAt: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    context: investors.loadContext(profile.investorId),
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot delete investor profiles." },
      { status: 403 }
    );
  }

  const { investorId } = await context.params;
  const { investors, conversations } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);
  if (!profile) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const PROTECTED_DEMO_IDS = new Set(["inv_david_chen", "inv_elena_vance"]);
  if (PROTECTED_DEMO_IDS.has(profile.investorId)) {
    return NextResponse.json(
      {
        error: "PROTECTED_DEMO_PROFILE",
        message:
          "Seeded demo profiles (David Chen & Elena Vance) are protected from deletion. You can freely create, edit, sync, and delete your own custom investor profiles.",
      },
      { status: 403 }
    );
  }

  const threads = conversations.listThreads(profile.investorId);
  for (const t of threads) {
    conversations.deleteThread(t.id);
  }

  const deleted = investors.deleteInvestor(profile.investorId);
  if (!deleted) {
    return NextResponse.json(
      { error: "DELETE_FAILED", message: "Unable to delete investor workspace." },
      { status: 500 }
    );
  }

  conversations.appendAudit({
    id: `aud_${Date.now()}_del`,
    actorRole: role,
    investorId: profile.investorId,
    investorName: profile.displayName,
    action: "investor.deleted",
    category: "memory",
    metadata: { deletedThreads: threads.length },
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json({ deleted: true, investorId: profile.investorId });
}
