import { NextRequest, NextResponse } from "next/server";
import { ApprovalDecisionSchema } from "@/core/domain/conversation";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  const { approvalId } = await context.params;
  const role = resolveRequestRole(req);
  const parsed = ApprovalDecisionSchema.safeParse(await req.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message },
      { status: 400 }
    );
  }

  const { orchestrator } = getContainer();
  try {
    const { approval, resumedRunId } = orchestrator.resolveApproval({
      approvalId,
      decision: parsed.data.decision,
      note: parsed.data.note,
      role,
    });
    return NextResponse.json({ approval, resumedRunId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Approval failed";
    return NextResponse.json(
      { error: "APPROVAL_ERROR", message: msg },
      { status: msg.startsWith("FORBIDDEN") ? 403 : 404 }
    );
  }
}
