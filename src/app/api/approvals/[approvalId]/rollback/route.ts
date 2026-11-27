import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot rollback paper executions." },
      { status: 403 }
    );
  }

  const { approvalId } = await context.params;
  const { orchestrator } = getContainer();

  try {
    const approval = orchestrator.rollbackApproval({ approvalId, role });
    return NextResponse.json({ approval });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Rollback failed";
    const status = message.includes("NOT_FOUND")
      ? 404
      : message.includes("FORBIDDEN")
        ? 403
        : 400;
    return NextResponse.json({ error: "ROLLBACK_ERROR", message }, { status });
  }
}
