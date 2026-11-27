import { describe, expect, it } from "vitest";
import { EvidenceAuditService } from "../evidence-audit.service";

describe("ClaimAnalyzerService + EvidenceAuditService (Noise, Claims, Conflicts & Ranking)", () => {
  const auditor = new EvidenceAuditService();

  it("extracts atomic claims with numbers, detects cross-lineage conflicts, and ranks primary releases above post-hoc opinion", () => {
    const report = auditor.audit({
      query: "gold real yields central bank buying",
      moveStartIso: "2026-11-20T14:00:00Z",
      moveEndIso: "2026-11-22T20:00:00Z",
      dropUnverifiedNoise: true,
      items: [
        {
          url: "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261120a.htm",
          title: "FOMC release: US real yields jumped +28 bps as officials signaled restrictive rates",
          text: "Federal Reserve policy statement confirmed higher real yields and tighter financial conditions.",
          publishedAt: "2026-11-20T13:00:00Z",
        },
        {
          url: "https://www.gold.org/goldhub/research/central-bank-buying-nov-2026",
          title: "World Gold Council: Central bank gold buying surged +14% in Q3",
          text: "Official reserve data shows sovereign bullion inflows rose +14% quarter over quarter.",
          publishedAt: "2026-11-20T12:00:00Z",
        },
        {
          url: "https://www.reuters.com/markets/commodities/gold-buying-slows-2026-11-24/",
          title: "Analysts say central bank gold buying slowed -12% this month",
          text: "Strategists believe gold inflows fell sharply after the dollar rally.",
          publishedAt: "2026-11-24T10:00:00Z",
        },
        {
          url: "https://clickbait-finance.example/gold-dead",
          title: "Gold is finished forever says anonymous trader",
          text: "Unverified blog post with no citations.",
          publishedAt: "2026-11-24T11:00:00Z",
        },
      ],
    });

    expect(report.noiseDomainsRejected).toBe(1);
    expect(report.keptLineageCount).toBe(3);

    // Primary pre-move official sources must strictly outrank post-hoc secondary commentary
    expect(report.lineages[0].authority).toBe("primary_official");
    expect(report.lineages[0].compositeScore).toBeGreaterThan(
      report.lineages[report.lineages.length - 1].compositeScore
    );

    // Extracted claims capture quantitative figures and distinguish opinion_commentary
    expect(report.claims.some((c) => c.extractedNumbers.includes("+28 bps"))).toBe(true);
    expect(report.claims.some((c) => c.extractedNumbers.includes("+14%"))).toBe(true);
    expect(report.claims.some((c) => c.claimType === "opinion_commentary")).toBe(true);

    // Explicit conflict flagged between WGC ("buying surged") and Reuters ("buying slowed")
    expect(report.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(report.conflicts.some((c) => c.subject === "gold_bullion")).toBe(true);
  });
});
