import { describe, expect, it } from "vitest";
import { createSourceAuditTool } from "../source-audit.tool";

describe("EvidenceAuditService & source-audit tool", () => {
  it("classifies primary sources, collapses syndicated duplicates, drops noise, and tags post-hoc commentary", async () => {
    const tool = createSourceAuditTool();
    const res = (await tool.execute({
      move_start_iso: "2026-11-20T14:00:00Z",
      move_end_iso: "2026-11-22T20:00:00Z",
      drop_unverified_noise: true,
      items_json: JSON.stringify([
        {
          url: "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261120a.htm?utm_source=twitter",
          title: "FOMC signals higher real rates for longer",
          text: "Federal Reserve officials indicated real interest rates may remain restrictive through next quarter.",
          publishedAt: "2026-11-20T13:30:00Z",
        },
        {
          url: "https://www.reuters.com/markets/gold-real-yields-2026-11-20/",
          title: "FOMC signals higher real rates for longer",
          text: "Federal Reserve officials indicated real interest rates may remain restrictive through next quarter as yields rise.",
          publishedAt: "2026-11-20T15:00:00Z",
        },
        {
          url: "https://random-crypto-blog.example/gold-crash-clickbait",
          title: "10 CRAZY reasons gold crashed overnight!",
          text: "Unverified blog speculation about hidden whale manipulation.",
          publishedAt: "2026-11-23T09:00:00Z",
        },
        {
          url: "https://www.ft.com/content/gold-post-mortem-2026",
          title: "Why bullion slid after hawkish Fed commentary",
          text: "Analysts look back at the week's gold drawdown and real yield repricing.",
          publishedAt: "2026-11-24T10:00:00Z",
        },
      ]),
    })) as {
      inputCount: number;
      uniqueOriginLineages: number;
      duplicatesCollapsed: number;
      noiseDomainsRejected: number;
      lineages: Array<{
        originUrl: string;
        authority: string;
        temporalRelation: string;
        syndicatedCopyCount: number;
      }>;
    };

    expect(res.inputCount).toBe(4);
    expect(res.noiseDomainsRejected).toBe(1);
    expect(res.duplicatesCollapsed).toBe(1);
    expect(res.uniqueOriginLineages).toBe(2);

    const fed = res.lineages.find((l) => l.authority === "primary_official")!;
    expect(fed.originUrl).not.toContain("utm_source");
    expect(fed.temporalRelation).toBe("pre_move_catalyst");
    expect(fed.syndicatedCopyCount).toBe(1);

    const ft = res.lineages.find((l) => l.authority === "reputable_secondary")!;
    expect(ft.temporalRelation).toBe("post_hoc_commentary");
  });
});
