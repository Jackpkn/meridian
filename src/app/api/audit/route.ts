import { NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";

export async function GET() {
  const { conversations } = getContainer();
  return NextResponse.json({
    events: conversations.listAudit(80),
  });
}
