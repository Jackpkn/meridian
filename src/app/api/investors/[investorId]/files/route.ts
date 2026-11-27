import { NextRequest, NextResponse } from "next/server";
import { PiiSafetyGuardService } from "@/core/services/pii-safety-guard.service";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB text/CSV/JSON limit
const safetyGuard = new PiiSafetyGuardService();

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
  const { investors, memory, conversations } = getContainer();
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
      const f = file as File;
      if (f.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          {
            error: "PAYLOAD_TOO_LARGE",
            message: `File exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit.`,
          },
          { status: 413 }
        );
      }
      fileName = String(f.name);
      content = await f.text();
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

  if (Buffer.byteLength(content, "utf8") > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      {
        error: "PAYLOAD_TOO_LARGE",
        message: `File content exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit.`,
      },
      { status: 413 }
    );
  }

  if (content.includes("\u0000")) {
    return NextResponse.json(
      {
        error: "UNSUPPORTED_MEDIA_TYPE",
        message: "Binary files are not supported. Upload UTF-8 text, Markdown, CSV, or JSON files.",
      },
      { status: 400 }
    );
  }

  // Deterministic OWASP LLM02 & ASI01 defense: redact raw PII/secrets and neutralize indirect prompt injections before saving
  const piiRes = safetyGuard.scanAndRedactPii(content);
  const injRes = safetyGuard.sanitizeUntrustedContent(piiRes.redactedText);
  const sanitizedContent = injRes.sanitizedText;

  const saved = memory.saveUploadedFile(profile.slug, fileName, sanitizedContent);
  conversations.appendAudit({
    id: `aud_${Date.now()}_file`,
    actorRole: role,
    investorId: profile.investorId,
    investorName: profile.displayName,
    action: "file.uploaded",
    category: "memory",
    metadata: {
      path: saved.relativePath,
      byteSize: saved.byteSize,
      piiRedactedCount: piiRes.findings.length,
      injectionPatternsNeutralized: injRes.findings.length,
    },
    createdAt: new Date().toISOString(),
  });

  return NextResponse.json(
    {
      ...saved,
      piiRedactedCount: piiRes.findings.length,
      injectionPatternsNeutralized: injRes.findings.length,
    },
    { status: 201 }
  );
}
