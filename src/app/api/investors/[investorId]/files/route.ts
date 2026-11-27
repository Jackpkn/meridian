import { NextRequest, NextResponse } from "next/server";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ investorId: string }> }
) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role cannot upload files." },
      { status: 403 }
    );
  }

  const { investorId } = await context.params;
  const { investors, memory } = getContainer();
  const profile = investors.findByIdOrSlug(investorId);
  if (!profile) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  let fileName = "";
  let content = "";
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (file && typeof file === "object" && "text" in file && "name" in file) {
      fileName = String((file as File).name);
      content = await (file as File).text();
    }
  } else {
    const body = (await req.json()) as { fileName?: string; content?: string };
    fileName = String(body.fileName || "").trim();
    content = String(body.content || "");
  }

  if (!fileName || !content) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "fileName and content are required." },
      { status: 400 }
    );
  }

  const saved = memory.saveUploadedFile(profile.slug, fileName, content);
  return NextResponse.json(saved, { status: 201 });
}
