import { describe, expect, it } from "vitest";
import { EconomicGraphService } from "../economic-graph.service";

describe("EconomicGraphService (Layer 1 Multi-Asset Direct & Indirect Graph)", () => {
  const graph = new EconomicGraphService();

  it("classifies Gold, Crypto, Forex, Equities, and Bonds accurately", () => {
    expect(graph.classifyAsset("GOLD")).toBe("gold_commodity");
    expect(graph.classifyAsset("BTC")).toBe("crypto");
    expect(graph.classifyAsset("USD/JPY")).toBe("forex");
    expect(graph.classifyAsset("EURUSD")).toBe("forex");
    expect(graph.classifyAsset("NVDA")).toBe("equity");
    expect(graph.classifyAsset("TLT")).toBe("bond_rates");
  });

  it("returns tailored FRED series per asset class (Japan yield for USDJPY, HY credit for BTC)", () => {
    expect(graph.getRecommendedFredSeries("USDJPY")).toContain("IRLTLT01JPM156N");
    expect(graph.getRecommendedFredSeries("USDJPY")).toContain("DEXJPUS");
    expect(graph.getRecommendedFredSeries("BTC")).toContain("BAMLH0A0HYM2");
    expect(graph.getRecommendedFredSeries("NVDA")).toContain("DGS10");
  });

  it("exposes both direct peers and indirect second-order channels without self-loops", () => {
    const nvdaLinks = graph.getTransmissionCandidates("NVDA");
    expect(nvdaLinks.some((l) => l.symbol === "SMH" && l.relationType === "direct")).toBe(true);
    expect(nvdaLinks.some((l) => l.symbol === "TSM" && l.relationType === "direct")).toBe(true);
    expect(nvdaLinks.some((l) => l.symbol === "USDJPY" && l.relationType === "indirect_second_order")).toBe(true);
    expect(nvdaLinks.some((l) => l.symbol === "NVDA")).toBe(false);

    const btcLinks = graph.getTransmissionCandidates("BTC");
    expect(btcLinks.some((l) => l.symbol === "IBIT" && l.relationType === "direct")).toBe(true);
    expect(btcLinks.some((l) => l.symbol === "USDJPY" && l.relationType === "indirect_second_order")).toBe(true);
    expect(btcLinks.some((l) => l.symbol === "BTC")).toBe(false);
  });
});
