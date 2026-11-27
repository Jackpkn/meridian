import { NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { checkDbHealth } from "@/infrastructure/db/client";

export async function GET() {
  const { investors, runtime } = getContainer();
  const db = await checkDbHealth();

  return NextResponse.json({
    service: "meridian-financial-intelligence",
    status: "ok",
    runtimeProvider: runtime.providerName,
    storageMode: db.configured ? "postgres+local" : "local-jsonl",
    database: db,
    investorsCount: investors.listProfiles().length,
    checkedAt: new Date().toISOString(),
  });
}
