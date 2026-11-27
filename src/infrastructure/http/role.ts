import type { NextRequest } from "next/server";
import { AdvisorRoleSchema, type AdvisorRole } from "@/core/domain/conversation";

export function resolveRequestRole(req: NextRequest): AdvisorRole {
  const raw =
    req.headers.get("x-advisor-role") ||
    req.nextUrl.searchParams.get("role") ||
    "ADVISOR";
  const parsed = AdvisorRoleSchema.safeParse(raw.toUpperCase());
  return parsed.success ? parsed.data : "ADVISOR";
}
