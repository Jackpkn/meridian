import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SuitabilityService } from "../suitability.service";
import { FsMemoryStore } from "@/infrastructure/repositories/fs-memory.store";
import { FsInvestorRepository } from "@/infrastructure/repositories/fs-investor.repository";

const investorsRoot = path.resolve(process.cwd(), "investors");
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-suitability-"));

describe("SuitabilityService & 2-Investor Profile Isolation", () => {
  const suitability = new SuitabilityService();
  const memory = new FsMemoryStore(investorsRoot, testDataDir);
  const repo = new FsInvestorRepository(investorsRoot, testDataDir, memory, suitability);

  afterAll(() => {
    fs.rmSync(testDataDir, { recursive: true, force: true });
  });

  it("loads exactly 2 contrasting investor profiles (Elena Vance & David Chen)", () => {
    const profiles = repo.listProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles.map((p) => p.slug).sort()).toEqual(["david-chen", "elena-vance"]);
  });

  it("blocks BTC for David Chen due to hard crypto exclusion while allowing conservative review", () => {
    const david = repo.findByIdOrSlug("david-chen")!;
    const cashFlow = suitability.computeCashFlow(david);
    expect(cashFlow.monthlyInvestableSurplus).toBe(3380);
    expect(cashFlow.emergencyRunwayMonths).toBeGreaterThan(20);

    const btcCheck = suitability.evaluateAllocation(david, {
      symbol: "BTC",
      proposedAmountUsd: 25_000,
    });
    expect(btcCheck.suitable).toBe(false);
    expect(btcCheck.recommendedAction).toBe("Avoid");
    expect(btcCheck.warnings.some((w) => w.toLowerCase().includes("crypto"))).toBe(true);
  });

  it("flags single-stock cap breach for Elena Vance when adding more NVDA", () => {
    const elena = repo.findByIdOrSlug("elena-vance")!;
    const nvdaCheck = suitability.evaluateAllocation(elena, {
      symbol: "NVDA",
      proposedAmountUsd: 50_000,
    });
    expect(nvdaCheck.suitable).toBe(false);
    expect(nvdaCheck.warnings.some((w) => w.toLowerCase().includes("single-stock"))).toBe(true);
  });

  it("computes contrasting dollar P&L and dip-buy headroom for an -8% gold move across both investors", () => {
    const elena = repo.findByIdOrSlug("elena-vance")!;
    const david = repo.findByIdOrSlug("david-chen")!;

    const elenaGold = suitability.evaluateMarketImpact(elena, { symbol: "GOLD", movePct: -8 });
    const davidGold = suitability.evaluateMarketImpact(david, { symbol: "GOLD", movePct: -8 });
    const davidCrypto = suitability.evaluateMarketImpact(david, { symbol: "BTC", movePct: -15 });

    expect(elenaGold.matchingHoldings.some((h) => h.symbol === "IAU")).toBe(true);
    expect(elenaGold.totalDollarImpactUsd).toBeLessThan(0);

    expect(davidGold.matchingHoldings.some((h) => h.symbol === "GLD")).toBe(true);
    expect(davidGold.totalDollarImpactUsd).toBeLessThan(elenaGold.totalDollarImpactUsd);
    expect(davidGold.dipBuyHeadroomUsd).toBeGreaterThan(0);

    // David's hard crypto exclusion keeps BTC dip-buy headroom at $0
    expect(davidCrypto.dipBuyHeadroomUsd).toBe(0);
  });
});
