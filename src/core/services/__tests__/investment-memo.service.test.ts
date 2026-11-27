import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorContext, InvestorProfile } from "@/core/domain/investor";
import { SuitabilityService } from "../suitability.service";
import { InvestmentMemoService } from "../investment-memo.service";

function buildContext(slug: "david-chen" | "elena-vance"): InvestorContext {
  const profile = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
  const suitability = new SuitabilityService();
  return {
    profile,
    cashFlow: suitability.computeCashFlow(profile),
    globalRules: "",
    investorProfileMarkdown: "",
    skillsMarkdown: "",
    preferencesMarkdown: "",
    goalsMarkdown: "",
    livingMemoryMarkdown: "",
    periodLogMarkdown: "",
    sessionNotesMarkdown: "",
    files: [],
  };
}

describe("InvestmentMemoService (IC Memo Export & Threshold Digest)", () => {
  const svc = new InvestmentMemoService();

  it("renders printable HTML and Markdown IC briefs containing verification receipts, approvals, and escaped XSS content", () => {
    const context = buildContext("david-chen");
    const thread = {
      id: "th_test",
      investorId: context.profile.investorId,
      title: "Gold Drawdown Review <script>alert(1)</script>",
      status: "completed" as const,
      lastPromptPreview: "Why did gold drop?",
      lastActivityAt: "2026-11-27T12:00:00Z",
      turnCount: 2,
    };

    const messages = [
      {
        id: "m1",
        threadId: "th_test",
        role: "user" as const,
        content: "Why did GLD drop?",
        createdAt: "2026-11-27T11:59:00Z",
      },
      {
        id: "m2",
        threadId: "th_test",
        role: "assistant" as const,
        content: "GLD declined -10.98% driven by credit spreads.",
        createdAt: "2026-11-27T12:00:00Z",
        verification: {
          status: "verified" as const,
          groundingRatePct: 100,
          totalClaimsChecked: 4,
          verifiedCount: 4,
          verifiedMatches: [],
          unverifiedClaims: [],
          primarySourceUrls: ["https://www.federalreserve.gov/"],
          dataQualityWarnings: [],
          criticReview: {
            verdict: "sound" as const,
            bearCase: "Higher real yields could pressure gold further.",
            blindSpots: [],
            invalidationTrigger: "10Y real yield > 2.5%",
            constraintCheckPassed: true,
          },
          checkedAt: "2026-11-27T12:00:00Z",
        },
      },
    ];

    const approvals = [
      {
        id: "apr_1",
        runId: "run_1",
        threadId: "th_test",
        investorId: context.profile.investorId,
        actionTitle: "Rebalance $25,000 CASH to SGOV",
        targetSummary: "SGOV",
        sizingOrScope: "$25,000",
        implications: "Preserves 24-mo runway.",
        state: "approved" as const,
        requestedAt: "2026-11-27T12:00:00Z",
        executionSummary: "Paper-executed REBALANCE $25,000 CASH → SGOV",
      },
    ];

    const html = svc.renderPrintableHtmlMemo({ thread, context, messages, approvals });
    expect(html).toContain("Meridian Private Wealth");
    expect(html).toContain("Print / Save PDF");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Paper-executed REBALANCE $25,000 CASH → SGOV");

    const md = svc.renderMarkdownMemo({ thread, context, messages, approvals });
    expect(md).toContain("# Meridian Investment Committee Brief");
    expect(md).toContain("https://www.federalreserve.gov/");
  });

  it("emits quiet threshold digest when zero alerts exist and actionable digest when breaches trigger", () => {
    const quiet = svc.renderThresholdDigest({
      alerts: [],
      scannedQuotes: [],
      scannedAt: "2026-11-27T12:00:00Z",
      liveScanned: true,
    });
    expect(quiet.hasMaterialAlerts).toBe(false);
    expect(quiet.alertCount).toBe(0);

    const active = svc.renderThresholdDigest({
      alerts: [
        {
          alertId: "a1",
          investorId: "inv_elena_vance",
          investorName: "Elena Vance",
          severity: "high",
          category: "concentration",
          symbol: "NVDA",
          title: "Hidden Look-Through Breach: NVDA at 27.48%",
          summary: "Direct + QQQM exceeds 25% cap.",
          suggestedPrompt: "Review NVDA",
          detectedAt: "2026-11-27T12:00:00Z",
        },
      ],
      scannedQuotes: [
        { symbol: "NVDA", provider: "yahoo", endClose: 127.19, returnPct: -14.06, windowEnd: "2026-11-25" },
      ],
      scannedAt: "2026-11-27T12:00:00Z",
      liveScanned: true,
    });
    expect(active.hasMaterialAlerts).toBe(true);
    expect(active.highSeverityCount).toBe(1);
    expect(active.markdown).toContain("NVDA at 27.48%");
    expect(active.slackText).toContain("Elena Vance");
  });
});
