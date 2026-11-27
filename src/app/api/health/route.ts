import { NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";

export async function GET() {
  const { investors, runtime } = getContainer();
  return NextResponse.json({
    service: "meridian-financial-intelligence",
    status: "ok",
    runtimeProvider: runtime.providerName,
    investorsCount: investors.listProfiles().length,
    checkedAt: new Date().toISOString(),
  });
}
