import { NextRequest, NextResponse } from "next/server";
import type { MarketMoveWindow } from "@/core/domain/market";
import {
  InvestmentMemoService,
  type DigestQuoteSummary,
} from "@/core/services/investment-memo.service";
import { OpportunityMonitorService } from "@/core/services/opportunity-monitor.service";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";
import { YahooBinancePriceAdapter } from "@/infrastructure/market/yahoo-binance-price.adapter";
import { WebhookNotifierAdapter } from "@/infrastructure/notifications/webhook-notifier.adapter";

const monitor = new OpportunityMonitorService();
const memoService = new InvestmentMemoService();
const priceAdapter = new YahooBinancePriceAdapter();
const webhookNotifier = new WebhookNotifierAdapter();

async function buildLiveDigest(includeLive: boolean) {
  const { investors, decisionLedger } = getContainer();
  const profiles = investors.listProfiles();

  const liveWindows: Record<string, MarketMoveWindow> = {};
  const scannedQuotes: DigestQuoteSummary[] = [];

  if (includeLive) {
    const unique = Array.from(
      new Set(
        profiles.flatMap((p) =>
          p.portfolio.holdings
            .map((h) => h.symbol.toUpperCase())
            .filter((s) => s !== "CASH" && s !== "SGOV")
        )
      )
    ).slice(0, 12);

    const settled = await Promise.allSettled(
      unique.map(async (sym) => ({
        sym,
        win: await priceAdapter.fetchPriceWindow({ symbol: sym, lookbackDays: 30 }),
      }))
    );

    for (const r of settled) {
      if (r.status === "fulfilled") {
        const { sym, win } = r.value;
        liveWindows[sym] = win;
        scannedQuotes.push({
          symbol: sym,
          provider: win.provider,
          endClose: win.endClose,
          returnPct: win.returnPct,
          windowEnd: win.windowEnd,
        });
      }
    }
    scannedQuotes.sort((a, b) => a.returnPct - b.returnPct);
  }

  const alerts = profiles.flatMap((profile) =>
    monitor.scanInvestor({
      profile,
      liveWindows,
      openDecisions: decisionLedger.listDecisions(profile.investorId),
    })
  );

  const digest = memoService.renderThresholdDigest({
    alerts,
    scannedQuotes,
    scannedAt: new Date().toISOString(),
    liveScanned: includeLive,
  });

  return { digest, alerts, scannedQuotes };
}

export async function GET(req: NextRequest) {
  const includeLive = req.nextUrl.searchParams.get("live") !== "false";
  const format = (req.nextUrl.searchParams.get("format") || "json").toLowerCase();
  const shouldPush = req.nextUrl.searchParams.get("push") === "true";

  // Optional CRON_SECRET guard ONLY when explicitly configured in environment
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (shouldPush && cronSecret) {
    const authHeader = req.headers.get("authorization") || "";
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "Invalid cron bearer token." },
        { status: 401 }
      );
    }
  }

  const { digest, alerts, scannedQuotes } = await buildLiveDigest(includeLive);

  let delivery = null;
  if (shouldPush) {
    delivery = await webhookNotifier.dispatch({
      digest,
      alerts,
      scannedQuotes,
    });
    if (delivery.pushed) {
      const { conversations } = getContainer();
      conversations.appendAudit({
        id: `aud_${Date.now()}_digest`,
        actorRole: "ADMIN",
        action: "digest.pushed",
        category: "tool",
        metadata: {
          alertCount: digest.alertCount,
          destinations: delivery.attempts.filter((a) => a.ok).length,
          liveScanned: includeLive,
        },
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (format === "markdown" || format === "md") {
    return new NextResponse(digest.markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="meridian-wealth-digest.md"',
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({
    ...digest,
    alerts,
    scannedQuotes,
    ...(delivery ? { delivery } : {}),
  });
}

export async function POST(req: NextRequest) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot push webhook alerts." },
      { status: 403 }
    );
  }

  let body: { live?: boolean; webhookUrl?: string; forceTest?: boolean } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // Allow empty JSON body (defaults to live=true + env webhooks)
  }

  const includeLive = body.live !== false;
  const { digest, alerts, scannedQuotes } = await buildLiveDigest(includeLive);
  const delivery = await webhookNotifier.dispatch({
    digest,
    alerts,
    scannedQuotes,
    overrideWebhookUrl: body.webhookUrl,
    forceTest: Boolean(body.forceTest),
  });

  if (delivery.pushed) {
    const { conversations } = getContainer();
    conversations.appendAudit({
      id: `aud_${Date.now()}_digest_push`,
      actorRole: role,
      action: "digest.pushed",
      category: "tool",
      metadata: {
        alertCount: digest.alertCount,
        destinations: delivery.attempts.filter((a) => a.ok).length,
        liveScanned: includeLive,
      },
      createdAt: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    ...digest,
    alerts,
    scannedQuotes,
    delivery,
  });
}
