import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BrokerImportService } from "@/core/services/broker-import.service";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";
import { AlpacaBrokerAdapter } from "@/infrastructure/market/alpaca-broker.adapter";

const brokerImport = new BrokerImportService();
const alpaca = new AlpacaBrokerAdapter();

const SyncRequestSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("broker_csv"),
    csvText: z.string().min(4).max(1_500_000),
    preserveExistingCashIfZero: z.boolean().optional().default(true),
    dryRun: z.boolean().optional().default(false),
  }),
  z.object({
    source: z.literal("alpaca"),
    apiKey: z.string().optional(),
    apiSecret: z.string().optional(),
    paper: z.boolean().optional().default(true),
    dryRun: z.boolean().optional().default(false),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot sync brokerage holdings." },
      { status: 403 }
    );
  }

  const { investorId } = await context.params;
  const { investors, memory, conversations } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);
  if (!profile) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: `Investor '${investorId}' not found.` },
      { status: 404 }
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

  const parsed = SyncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: "Invalid broker sync request.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  try {
    const synced =
      parsed.data.source === "alpaca"
        ? await alpaca.fetchReadOnlyPositions({
            apiKey: parsed.data.apiKey,
            apiSecret: parsed.data.apiSecret,
            paper: parsed.data.paper,
          })
        : brokerImport.parseBrokerCsv(parsed.data.csvText);

    if (synced.positions.length === 0 && synced.liquidCash === 0) {
      return NextResponse.json(
        {
          error: "EMPTY_SYNC",
          message:
            synced.warnings[0] ||
            "No valid holdings or cash balance found in broker feed.",
        },
        { status: 400 }
      );
    }

    const { updatedProfile, diff } = brokerImport.mergeSyncedHoldings(
      profile,
      synced,
      {
        preserveExistingCashIfZero:
          parsed.data.source === "broker_csv"
            ? parsed.data.preserveExistingCashIfZero
            : false,
      }
    );

    if (parsed.data.dryRun) {
      return NextResponse.json({
        dryRun: true,
        diff,
        previewHoldings: updatedProfile.portfolio.holdings,
      });
    }

    const saved = investors.saveProfile(updatedProfile);
    const manifestPath = memory.writeAuditManifest({
      investorSlug: profile.slug,
      action: `broker_sync_${parsed.data.source}`,
      before: {
        totalValue: profile.portfolio.totalValue,
        liquidCash: profile.portfolio.liquidCash,
        holdingsCount: profile.portfolio.holdings.length,
      },
      after: {
        provider: diff.providerLabel,
        totalValue: saved.portfolio.totalValue,
        liquidCash: saved.portfolio.liquidCash,
        holdingsCount: saved.portfolio.holdings.length,
        added: diff.addedSymbols,
        removed: diff.removedSymbols,
      },
    });

    conversations.appendAudit({
      id: `aud_${Date.now()}_sync`,
      actorRole: role,
      investorId: profile.investorId,
      investorName: profile.displayName,
      action: "broker.synced",
      category: "memory",
      metadata: {
        source: diff.providerLabel,
        positionsCount: diff.positionsCount,
        totalDeltaUsd: diff.totalDeltaUsd,
        manifestPath,
      },
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({
      dryRun: false,
      diff,
      profile: saved,
      manifestPath,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "BROKER_SYNC_FAILED",
        message: err instanceof Error ? err.message : "Broker sync failed.",
      },
      { status: 400 }
    );
  }
}
