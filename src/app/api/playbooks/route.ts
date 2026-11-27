import { NextRequest, NextResponse } from "next/server";
import { CreatePlaybookSchema } from "@/core/domain/intelligence";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function GET() {
  const { conversations } = getContainer();
  return NextResponse.json({ playbooks: conversations.listPlaybooks() });
}

export async function POST(req: NextRequest) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = CreatePlaybookSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message },
      { status: 400 }
    );
  }

  const { conversations } = getContainer();
  const playbook = {
    id: `pb_${Date.now()}`,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  conversations.addPlaybook(playbook);
  return NextResponse.json({ playbook }, { status: 201 });
}
