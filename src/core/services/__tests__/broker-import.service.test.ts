import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvestorProfile } from "@/core/domain/investor";
import {
  WebhookNotifierAdapter,
  validateSafeWebhookUrl,
} from "@/infrastructure/notifications/webhook-notifier.adapter";
import { BrokerImportService } from "../broker-import.service";

function loadProfile(slug: "david-chen" | "elena-vance"): InvestorProfile {
  return JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "investors", slug, "profile.json"),
      "utf-8"
    )
  ) as InvestorProfile;
}

describe("BrokerImportService & WebhookNotifierAdapter", () => {
  const importer = new BrokerImportService();

  it("parses Fidelity-style quoted CSV with cash sweep (SPAXX) and computes exact reconciliation diff", () => {
    const csv = [
      "Account Summary - Brokerage",
      'Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total',
      'NVDA,"NVIDIA CORP, INC.",1200,$140.00,"$168,000.00","$95,000.00"',
      'QQQM,"INVESCO NASDAQ 100 ETF",1120,$215.00,"$240,800.00","$182,000.00"',
      'VTI,"VANGUARD TOTAL STOCK ETF",300,$290.00,"$87,000.00","$75,000.00"',
      'SPAXX**,"FIDELITY GOVERNMENT MONEY MARKET",75000,$1.00,"$75,000.00","$75,000.00"',
      'Account Total,,,,"570,800.00",',
    ].join("\n");

    const parsed = importer.parseBrokerCsv(csv);
    expect(parsed.providerLabel).toBe("Fidelity CSV");
    expect(parsed.liquidCash).toBe(75000);
    expect(parsed.positions).toHaveLength(3);
    expect(parsed.positions.find((p) => p.symbol === "NVDA")?.shares).toBe(1200);
    expect(parsed.positions.find((p) => p.symbol === "NVDA")?.costBasisUsd).toBe(95000);

    const elena = loadProfile("elena-vance");
    const { updatedProfile, diff } = importer.mergeSyncedHoldings(elena, parsed);
    expect(diff.addedSymbols).toContain("VTI");
    expect(diff.updatedSymbols).toContain("NVDA");
    expect(diff.removedSymbols).toContain("BTC");
    expect(updatedProfile.portfolio.liquidCash).toBe(75000);
    expect(updatedProfile.portfolio.totalValue).toBeCloseTo(570800, 1);
    // Preserves existing acquiredAt metadata on updated holdings
    expect(
      updatedProfile.portfolio.holdings.find((h) => h.symbol === "NVDA")?.acquiredAt
    ).toBe("2025-03-10");
  });

  it("blocks insecure HTTP, localhost, private IP, and cloud metadata webhook URLs (SSRF guard)", () => {
    expect(validateSafeWebhookUrl("http://hooks.slack.com/services/a/b/c").valid).toBe(false);
    expect(validateSafeWebhookUrl("https://localhost:3000/hook").valid).toBe(false);
    expect(validateSafeWebhookUrl("https://127.0.0.1/hook").valid).toBe(false);
    expect(validateSafeWebhookUrl("https://169.254.169.254/latest/meta-data").valid).toBe(false);
    expect(validateSafeWebhookUrl("https://10.0.0.5/internal").valid).toBe(false);
    expect(validateSafeWebhookUrl("https://hooks.slack.com/services/T00/B00/XXX").valid).toBe(true);
  });

  it("enforces threshold-only zero-spam gating when hasMaterialAlerts is false", async () => {
    const notifier = new WebhookNotifierAdapter();
    const res = await notifier.dispatch({
      digest: {
        generatedAt: "2026-11-27T12:00:00Z",
        liveScanned: true,
        hasMaterialAlerts: false,
        alertCount: 0,
        highSeverityCount: 0,
        headline: "Quiet",
        markdown: "# Quiet",
        slackText: "Quiet",
      },
      alerts: [],
      scannedQuotes: [],
      overrideWebhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
    });

    expect(res.pushed).toBe(false);
    expect(res.attempts).toHaveLength(0);
    expect(res.skippedReason).toMatch(/within configured thresholds/i);
  });
});
