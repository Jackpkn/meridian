import * as fs from "node:fs";
import * as path from "node:path";
import type {
  MemoryStorePort,
  MemoryWriteInput,
} from "@/core/ports/repositories";

function safeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^inv_/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizePeriod(raw?: string): string {
  const now = new Date();
  const fallback = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  if (!raw?.trim()) return fallback;
  const iso = raw.trim().match(/^(20\d{2})[-/](\d{1,2})$/);
  return iso ? `${iso[1]}-${iso[2].padStart(2, "0")}` : fallback;
}

export class FsMemoryStore implements MemoryStorePort {
  constructor(
    private readonly investorsRoot: string,
    private readonly dataDir: string
  ) {}

  readLivingMemory(investorSlug: string): string {
    const filePath = path.join(this.dataDir, "memory", `${safeSlug(investorSlug)}.md`);
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  }

  writeLivingMemory(investorSlug: string, markdown: string): string {
    const filePath = path.join(this.dataDir, "memory", `${safeSlug(investorSlug)}.md`);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, markdown, "utf8");
    return filePath;
  }

  appendMemory(input: MemoryWriteInput): { updatedFiles: string[]; summary: string } {
    const slug = safeSlug(input.investorSlug);
    const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
    const actor = input.actorLabel ?? "ADVISOR";

    if (input.section === "period_review") {
      const period = normalizePeriod(input.period);
      const filePath = path.join(this.dataDir, "periods", slug, `${period}.md`);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const prev = fs.existsSync(filePath)
        ? fs.readFileSync(filePath, "utf8")
        : `# Period Review Log (${period})\n`;
      fs.writeFileSync(
        filePath,
        `${prev.trimEnd()}\n- [${ts} · ${actor}] ${input.noteText.trim()}\n`,
        "utf8"
      );
      return { updatedFiles: [filePath], summary: `Logged period review (${period}).` };
    }

    if (input.section === "session_short_term" && input.threadId) {
      const safeThread = input.threadId.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filePath = path.join(this.dataDir, "sessions-notes", slug, `${safeThread}.md`);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const prev = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
      const lines = prev
        .split("\n")
        .filter(Boolean)
        .concat(`- [${ts} · ${actor}] ${input.noteText.trim()}`)
        .slice(-24);
      fs.writeFileSync(filePath, `${lines.join("\n")}\n`, "utf8");
      return { updatedFiles: [filePath], summary: "Recorded session note." };
    }

    const updatedFiles: string[] = [];
    const memPath = path.join(this.dataDir, "memory", `${slug}.md`);
    fs.mkdirSync(path.dirname(memPath), { recursive: true });
    const prev = fs.existsSync(memPath)
      ? fs.readFileSync(memPath, "utf8")
      : `# Living Investor Memory — ${slug}\n`;
    fs.writeFileSync(
      memPath,
      `${prev.trimEnd()}\n- [${ts} · ${actor} · ${input.section}] ${input.noteText.trim()}\n`,
      "utf8"
    );
    updatedFiles.push(memPath);

    if (input.section === "research_note") {
      const dateStr = new Date().toISOString().slice(0, 10);
      const researchPath = path.join(
        this.dataDir,
        "research-history",
        slug,
        `${dateStr}.md`
      );
      fs.mkdirSync(path.dirname(researchPath), { recursive: true });
      const existing = fs.existsSync(researchPath)
        ? fs.readFileSync(researchPath, "utf8")
        : `# Research History (${dateStr})\n`;
      fs.writeFileSync(
        researchPath,
        `${existing.trimEnd()}\n- [${ts} · ${actor}] ${input.noteText.trim()}\n`,
        "utf8"
      );
      updatedFiles.push(researchPath);
    }

    return {
      updatedFiles,
      summary: `Persisted ${input.section} entry for ${slug}.`,
    };
  }

  readPeriodLog(investorSlug: string): string {
    const dir = path.join(this.dataDir, "periods", safeSlug(investorSlug));
    if (!fs.existsSync(dir)) return "";
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .sort()
      .reverse()
      .slice(0, 3)
      .map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim())
      .join("\n\n");
  }

  readSessionNotes(investorSlug: string, threadId: string): string {
    const safeThread = threadId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filePath = path.join(
      this.dataDir,
      "sessions-notes",
      safeSlug(investorSlug),
      `${safeThread}.md`
    );
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  }

  readWorkspaceFile(
    investorSlug: string,
    relativePath: string
  ): { filePath: string; content: string; truncated: boolean } {
    const slug = safeSlug(investorSlug);
    if (!slug) {
      throw new Error("Invalid investor slug.");
    }
    const cleaned = relativePath.replace(/^\/+/, "").replace(/\.\./g, "");
    const investorDir = path.resolve(this.investorsRoot, slug);
    const uploadsDir = path.resolve(this.dataDir, "uploads", slug);
    const researchDir = path.resolve(this.dataDir, "research-history", slug);

    const allowedRoots = [investorDir, uploadsDir, researchDir];
    const isInsideAllowed = (candidate: string) =>
      allowedRoots.some((root) => candidate.startsWith(`${root}${path.sep}`));

    const candidates = [
      path.resolve(investorDir, cleaned),
      path.resolve(uploadsDir, cleaned),
      path.resolve(uploadsDir, path.basename(cleaned)),
      path.resolve(researchDir, cleaned),
      path.resolve(researchDir, path.basename(cleaned)),
    ];
    const resolved = candidates.find(
      (p) => isInsideAllowed(p) && fs.existsSync(p) && fs.statSync(p).isFile()
    );
    if (!resolved) {
      throw new Error(`Workspace file '${relativePath}' not found for '${slug}'.`);
    }
    const raw = fs.readFileSync(resolved, "utf8");
    const maxChars = 20_000;
    return {
      filePath: cleaned,
      content: raw.length > maxChars ? raw.slice(0, maxChars) : raw,
      truncated: raw.length > maxChars,
    };
  }

  saveUploadedFile(
    investorSlug: string,
    fileName: string,
    content: string
  ): { relativePath: string; byteSize: number } {
    const slug = safeSlug(investorSlug);
    const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
    const target = path.join(this.dataDir, "uploads", slug, safeName);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
    return {
      relativePath: `uploads/${safeName}`,
      byteSize: Buffer.byteLength(content, "utf8"),
    };
  }

  writeAuditManifest(input: {
    investorSlug: string;
    action: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }): string {
    const slug = safeSlug(input.investorSlug);
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const safeAction = input.action.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
    const target = path.join(
      this.dataDir,
      "audit-manifests",
      slug,
      `${ts}-${safeAction}.json`
    );
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      JSON.stringify({ ...input, timestamp: new Date().toISOString() }, null, 2),
      "utf8"
    );
    return target;
  }
}
