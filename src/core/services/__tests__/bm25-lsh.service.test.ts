import { describe, expect, it } from "vitest";
import { Bm25LshService } from "../bm25-lsh.service";
import { EvidenceAuditService } from "../evidence-audit.service";

describe("Bm25LshService & Entity-Anchored Evidence Deduplication", () => {
  const bm25Lsh = new Bm25LshService();
  const audit = new EvidenceAuditService();

  it("prevents cross-company boilerplate templates from falsely merging across different issuers", () => {
    const report = audit.audit({
      query: "quarterly earnings revenue guidance",
      items: [
        {
          url: "https://www.reuters.com/technology/apple-quarterly-earnings-2026",
          title: "Apple beats quarterly revenue estimates as cloud services demand accelerates strongly",
          text: "Apple reported quarterly revenue ahead of consensus estimates as cloud services demand accelerated strongly across North America and Europe.",
          publishedAt: "2026-11-26T16:00:00Z",
        },
        {
          url: "https://www.bloomberg.com/news/microsoft-quarterly-earnings-2026",
          title: "Microsoft beats quarterly revenue estimates as cloud services demand accelerates strongly",
          text: "Microsoft reported quarterly revenue ahead of consensus estimates as cloud services demand accelerated strongly across North America and Europe.",
          publishedAt: "2026-11-26T16:05:00Z",
        },
      ],
    });

    // Even with near-identical template wording, AAPL and MSFT entity fingerprints MUST keep them separate
    expect(report.keptLineageCount).toBe(2);
    expect(report.lineages.map((l) => l.entityIds).flat()).toEqual(
      expect.arrayContaining(["AAPL", "MSFT"])
    );
  });

  it("prevents historical articles outside the 48-hour sliding window from merging into breaking coverage", () => {
    const report = audit.audit({
      query: "NVIDIA export restrictions",
      items: [
        {
          url: "https://www.reuters.com/markets/nvidia-export-restrictions-may-2026",
          title: "NVIDIA faces tighter semiconductor export restrictions on advanced AI GPUs",
          text: "New semiconductor export restrictions may limit NVIDIA shipments of advanced AI GPUs to restricted destinations.",
          publishedAt: "2026-05-10T10:00:00Z",
        },
        {
          url: "https://www.ft.com/content/nvidia-export-restrictions-nov-2026",
          title: "NVIDIA faces tighter semiconductor export restrictions on advanced AI GPUs",
          text: "New semiconductor export restrictions may limit NVIDIA shipments of advanced AI GPUs to restricted destinations this quarter.",
          publishedAt: "2026-11-26T10:00:00Z",
        },
      ],
    });

    expect(report.keptLineageCount).toBe(2);
  });

  it("ranks exact financial tickers and macro terms highest via BM25 without dense embeddings", () => {
    const scores = bm25Lsh.scoreBm25(
      [
        { id: "a", text: "NVIDIA NVDA export restrictions impact Hopper and Blackwell GPU sales" },
        { id: "b", text: "Broad market equities moved sideways ahead of holiday trading" },
        { id: "c", text: "Gold bullion declined as real yields rose on FOMC minutes" },
      ],
      "NVDA export restrictions"
    );

    expect(scores.get("a")).toBe(1);
    expect(scores.get("b") ?? 0).toBe(0);
    expect(scores.get("c") ?? 0).toBe(0);
  });
});
