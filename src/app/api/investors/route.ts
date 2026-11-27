import { NextRequest, NextResponse } from "next/server";
import { CreateInvestorInputSchema } from "@/core/domain/investor";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function GET() {
  const { investors, conversations, suitability, runtime } = getContainer();
  const list = investors.listProfiles().map((profile) => ({
    profile,
    cashFlow: suitability.computeCashFlow(profile),
    threads: conversations.listThreads(profile.investorId),
  }));

  return NextResponse.json({
    investors: list,
    runtimeProvider: runtime.providerName,
  });
}

export async function POST(req: NextRequest) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot create investor profiles." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = CreateInvestorInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: "Invalid investor profile fields.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const { investors, conversations, suitability, memory } = getContainer();
  const profile = investors.createInvestor(parsed.data);
  const deskThread = conversations.createThread(
    profile.investorId,
    `${profile.displayName} — Wealth Intelligence Desk`
  );

  memory.writeAuditManifest({
    investorSlug: profile.slug,
    action: "investor_created",
    before: {},
    after: {
      investorId: profile.investorId,
      totalValue: profile.portfolio.totalValue,
      liquidCash: profile.portfolio.liquidCash,
      holdingsCount: profile.portfolio.holdings.length,
    },
  });

  conversations.appendAudit({
    id: `aud_${Date.now()}`,
    actorRole: role,
    investorId: profile.investorId,
    investorName: profile.displayName,
    threadId: deskThread.id,
    action: "investor.created",
    category: "memory",
    metadata: {
      totalValue: profile.portfolio.totalValue,
      holdingsCount: profile.portfolio.holdings.length,
    },
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json(
    {
      profile,
      cashFlow: suitability.computeCashFlow(profile),
      threads: [deskThread],
    },
    { status: 201 }
  );
}
