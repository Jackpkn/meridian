import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";

export async function GET(req: NextRequest) {
  const { snapshots } = getContainer();
  const investorId = req.nextUrl.searchParams.get("investorId")?.trim();
  const list = investorId
    ? snapshots.listByInvestor(investorId, 60)
    : snapshots.listSnapshots(60);

  return NextResponse.json({ snapshots: list });
}
