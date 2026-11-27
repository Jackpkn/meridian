import { NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";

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
