import * as fs from "node:fs";
import * as path from "node:path";
import type {
  ApprovalRequest,
  AuditEntry,
  ChatMessage,
  ResearchThread,
  ToolExecution,
} from "@/core/domain/conversation";
import type { Playbook } from "@/core/domain/intelligence";
import type {
  ConversationStorePort,
  InvestorRepositoryPort,
} from "@/core/ports/repositories";
import type { PostgresSyncBridge } from "@/infrastructure/db/postgres-sync.bridge";
import { DEFAULT_PLAYBOOKS } from "./default-playbooks";

export class JsonlConversationStore implements ConversationStorePort {
  private readonly threads = new Map<string, ResearchThread>();
  private readonly messages = new Map<string, ChatMessage[]>();
  private readonly toolExecs = new Map<string, ToolExecution[]>();
  private readonly approvals = new Map<string, ApprovalRequest>();
  private readonly playbooks: Playbook[] = [...DEFAULT_PLAYBOOKS];
  private readonly audit: AuditEntry[] = [];
  private readonly sessionsDir: string;
  private readonly auditFilePath: string;
  private readonly playbooksFilePath: string;

  constructor(
    investors: InvestorRepositoryPort,
    dataDir: string,
    private readonly pgSync?: PostgresSyncBridge
  ) {
    this.sessionsDir = path.join(dataDir, "sessions");
    this.auditFilePath = path.join(dataDir, "audit-log.jsonl");
    this.playbooksFilePath = path.join(dataDir, "playbooks.jsonl");
    this.seedDefaults(investors);
    this.hydrateFromDisk();
  }

  private seedDefaults(investors: InvestorRepositoryPort): void {
    const now = new Date().toISOString();
    for (const profile of investors.listProfiles()) {
      const ctx = investors.loadContext(profile.investorId);
      const threadId = `th_${profile.slug.replace(/-/g, "_")}_desk`;
      this.threads.set(threadId, {
        id: threadId,
        investorId: profile.investorId,
        title: "Wealth Intelligence Desk",
        status: "idle",
        lastPromptPreview: `Portfolio $${profile.portfolio.totalValue.toLocaleString("en-US")} · ${profile.riskProfile}`,
        lastActivityAt: now,
        turnCount: 0,
        pinned: true,
        activeLock: null,
      });

      const welcome: ChatMessage = {
        id: `msg_welcome_${profile.slug}`,
        threadId,
        role: "system",
        content: [
          `### ${profile.displayName} — Private Wealth Desk Ready`,
          `- **Portfolio:** **$${profile.portfolio.totalValue.toLocaleString("en-US")}** | **Liquid Cash:** **$${profile.portfolio.liquidCash.toLocaleString("en-US")}** | **Runway:** **${ctx?.cashFlow.emergencyRunwayMonths ?? 0} mo**`,
          `- **Monthly Investable Surplus:** **$${(ctx?.cashFlow.monthlyInvestableSurplus ?? 0).toLocaleString("en-US")}/mo** | **Risk:** ${profile.riskProfile} (${profile.horizon})`,
          `- **Exclusions:** ${profile.constraints.exclusions.join(", ") || "None"}`,
          `- **Review Trigger:** ${profile.nextReviewTrigger}`,
        ].join("\n"),
        createdAt: now,
      };
      this.messages.set(threadId, [welcome]);
    }
  }

  listThreads(investorId?: string): ResearchThread[] {
    const all = Array.from(this.threads.values());
    const filtered = investorId
      ? all.filter((t) => t.investorId === investorId)
      : all;
    return filtered.sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime()
    );
  }

  getThread(threadId: string): ResearchThread | null {
    return this.threads.get(threadId) ?? null;
  }

  createThread(investorId: string, title: string): ResearchThread {
    const now = new Date().toISOString();
    const thread: ResearchThread = {
      id: `th_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      investorId,
      title: title.trim() || "New research session",
      status: "idle",
      lastPromptPreview: "Ask a market question or run a suitability check",
      lastActivityAt: now,
      turnCount: 0,
      activeLock: null,
    };
    this.threads.set(thread.id, thread);
    this.messages.set(thread.id, []);
    this.persistLine(investorId, thread.id, { type: "thread", thread });
    this.pgSync?.syncThread(thread);
    return thread;
  }

  updateThread(
    threadId: string,
    patch: Partial<Pick<ResearchThread, "title" | "pinned" | "status" | "lastPromptPreview" | "lastActivityAt" | "turnCount" | "activeLock">>
  ): ResearchThread | null {
    const current = this.threads.get(threadId);
    if (!current) return null;
    const updated: ResearchThread = { ...current, ...patch };
    this.threads.set(threadId, updated);
    this.persistLine(updated.investorId, threadId, { type: "thread", thread: updated });
    this.pgSync?.syncThread(updated);
    return updated;
  }

  deleteThread(threadId: string): boolean {
    const existing = this.threads.get(threadId);
    if (!existing) return false;
    this.threads.delete(threadId);
    this.messages.delete(threadId);
    this.toolExecs.delete(threadId);
    for (const [aprId, apr] of this.approvals.entries()) {
      if (apr.threadId === threadId) {
        this.approvals.delete(aprId);
      }
    }
    try {
      const file = this.sessionFilePath(existing.investorId, threadId);
      if (fs.existsSync(file)) {
        fs.rmSync(file, { force: true });
      }
    } catch {
      // Non-fatal in read-only environments
    }
    this.pgSync?.deleteThread(threadId);
    return true;
  }

  listMessages(threadId: string): ChatMessage[] {
    return [...(this.messages.get(threadId) ?? [])];
  }

  appendMessage(investorId: string, message: ChatMessage): void {
    const list = this.messages.get(message.threadId) ?? [];
    list.push(message);
    this.messages.set(message.threadId, list);
    this.persistLine(investorId, message.threadId, { type: "message", message });
    this.pgSync?.syncMessage(investorId, message);
  }

  listToolExecutions(threadId: string): ToolExecution[] {
    return [...(this.toolExecs.get(threadId) ?? [])];
  }

  upsertToolExecution(investorId: string, exec: ToolExecution): void {
    const list = this.toolExecs.get(exec.threadId) ?? [];
    const idx = list.findIndex((e) => e.id === exec.id);
    if (idx >= 0) list[idx] = exec;
    else list.push(exec);
    this.toolExecs.set(exec.threadId, list);
    this.persistLine(investorId, exec.threadId, { type: "tool", exec });
  }

  listApprovals(threadId?: string): ApprovalRequest[] {
    const all = Array.from(this.approvals.values());
    return threadId ? all.filter((a) => a.threadId === threadId) : all;
  }

  getApproval(approvalId: string): ApprovalRequest | null {
    return this.approvals.get(approvalId) ?? null;
  }

  upsertApproval(approval: ApprovalRequest): void {
    this.approvals.set(approval.id, approval);
    this.persistLine(approval.investorId, approval.threadId, {
      type: "approval",
      approval,
    });
    this.pgSync?.syncApproval(approval);
  }

  listPlaybooks(): Playbook[] {
    return [...this.playbooks];
  }

  addPlaybook(playbook: Playbook): void {
    const idx = this.playbooks.findIndex((p) => p.id === playbook.id);
    if (idx >= 0) this.playbooks[idx] = playbook;
    else this.playbooks.unshift(playbook);
    this.appendJsonl(this.playbooksFilePath, playbook);
    this.pgSync?.syncPlaybook(playbook);
  }

  listAudit(limit = 50): AuditEntry[] {
    return this.audit.slice(0, limit);
  }

  appendAudit(entry: AuditEntry): void {
    this.audit.unshift(entry);
    if (this.audit.length > 300) this.audit.length = 300;
    this.appendJsonl(this.auditFilePath, entry);
    this.pgSync?.syncAudit(entry);
  }

  private sessionFilePath(investorId: string, threadId: string): string {
    return path.join(
      this.sessionsDir,
      investorId.replace(/[^a-zA-Z0-9_-]/g, "_"),
      `${threadId.replace(/[^a-zA-Z0-9_-]/g, "_")}.jsonl`
    );
  }

  private appendJsonl(filePath: string, payload: unknown): void {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.appendFileSync(filePath, `${JSON.stringify(payload)}\n`, "utf8");
    } catch {
      // Non-fatal in read-only environments
    }
  }

  private persistLine(investorId: string, threadId: string, payload: unknown): void {
    this.appendJsonl(this.sessionFilePath(investorId, threadId), payload);
  }

  private hydrateFromDisk(): void {
    if (fs.existsSync(this.sessionsDir)) {
      for (const dir of fs.readdirSync(this.sessionsDir, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        const folder = path.join(this.sessionsDir, dir.name);
        for (const file of fs.readdirSync(folder).filter((f) => f.endsWith(".jsonl"))) {
          const lines = fs
            .readFileSync(path.join(folder, file), "utf8")
            .split("\n")
            .filter(Boolean);
          for (const line of lines) {
            try {
              const rec = JSON.parse(line) as {
                type: string;
                thread?: ResearchThread;
                message?: ChatMessage;
                exec?: ToolExecution;
                approval?: ApprovalRequest;
              };
              if (rec.type === "thread" && rec.thread) {
                this.threads.set(rec.thread.id, { ...rec.thread, activeLock: null });
              } else if (rec.type === "message" && rec.message) {
                const list = this.messages.get(rec.message.threadId) ?? [];
                if (!list.some((m) => m.id === rec.message!.id)) list.push(rec.message);
                this.messages.set(rec.message.threadId, list);
              } else if (rec.type === "tool" && rec.exec) {
                const list = this.toolExecs.get(rec.exec.threadId) ?? [];
                const existingIdx = list.findIndex((e) => e.id === rec.exec!.id);
                if (existingIdx >= 0) list[existingIdx] = rec.exec;
                else list.push(rec.exec);
                this.toolExecs.set(rec.exec.threadId, list);
              } else if (rec.type === "approval" && rec.approval) {
                this.approvals.set(rec.approval.id, rec.approval);
              }
            } catch {
              // Skip malformed JSONL line
            }
          }
        }
      }
    }

    if (fs.existsSync(this.auditFilePath)) {
      const lines = fs
        .readFileSync(this.auditFilePath, "utf8")
        .split("\n")
        .filter(Boolean);
      const parsed: AuditEntry[] = [];
      for (const line of lines) {
        try {
          parsed.push(JSON.parse(line) as AuditEntry);
        } catch {
          // Skip malformed audit line
        }
      }
      // Keep latest 300 entries in newest-first order
      this.audit.splice(0, this.audit.length, ...parsed.slice(-300).reverse());
    }

    if (fs.existsSync(this.playbooksFilePath)) {
      const lines = fs
        .readFileSync(this.playbooksFilePath, "utf8")
        .split("\n")
        .filter(Boolean);
      for (const line of lines) {
        try {
          const pb = JSON.parse(line) as Playbook;
          const idx = this.playbooks.findIndex((p) => p.id === pb.id);
          if (idx >= 0) this.playbooks[idx] = pb;
          else this.playbooks.unshift(pb);
        } catch {
          // Skip malformed playbook line
        }
      }
    }
  }
}
