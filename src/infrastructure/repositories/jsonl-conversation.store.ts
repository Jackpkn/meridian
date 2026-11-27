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
import { DEFAULT_PLAYBOOKS } from "./default-playbooks";

export class JsonlConversationStore implements ConversationStorePort {
  private readonly threads = new Map<string, ResearchThread>();
  private readonly messages = new Map<string, ChatMessage[]>();
  private readonly toolExecs = new Map<string, ToolExecution[]>();
  private readonly approvals = new Map<string, ApprovalRequest>();
  private readonly playbooks: Playbook[] = [...DEFAULT_PLAYBOOKS];
  private readonly audit: AuditEntry[] = [];
  private readonly sessionsDir: string;

  constructor(investors: InvestorRepositoryPort, dataDir: string) {
    this.sessionsDir = path.join(dataDir, "sessions");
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
    return updated;
  }

  deleteThread(threadId: string): boolean {
    const existing = this.threads.get(threadId);
    if (!existing) return false;
    this.threads.delete(threadId);
    this.messages.delete(threadId);
    this.toolExecs.delete(threadId);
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
  }

  listPlaybooks(): Playbook[] {
    return [...this.playbooks];
  }

  addPlaybook(playbook: Playbook): void {
    this.playbooks.unshift(playbook);
  }

  listAudit(limit = 50): AuditEntry[] {
    return this.audit.slice(0, limit);
  }

  appendAudit(entry: AuditEntry): void {
    this.audit.unshift(entry);
    if (this.audit.length > 300) this.audit.length = 300;
  }

  private persistLine(investorId: string, threadId: string, payload: unknown): void {
    try {
      const file = path.join(
        this.sessionsDir,
        investorId.replace(/[^a-zA-Z0-9_-]/g, "_"),
        `${threadId.replace(/[^a-zA-Z0-9_-]/g, "_")}.jsonl`
      );
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, `${JSON.stringify(payload)}\n`, "utf8");
    } catch {
      // Non-fatal in read-only environments
    }
  }

  private hydrateFromDisk(): void {
    if (!fs.existsSync(this.sessionsDir)) return;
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
            };
            if (rec.type === "thread" && rec.thread) {
              this.threads.set(rec.thread.id, { ...rec.thread, activeLock: null });
            } else if (rec.type === "message" && rec.message) {
              const list = this.messages.get(rec.message.threadId) ?? [];
              if (!list.some((m) => m.id === rec.message!.id)) list.push(rec.message);
              this.messages.set(rec.message.threadId, list);
            } else if (rec.type === "tool" && rec.exec) {
              const list = this.toolExecs.get(rec.exec.threadId) ?? [];
              if (!list.some((e) => e.id === rec.exec!.id)) list.push(rec.exec);
              this.toolExecs.set(rec.exec.threadId, list);
            }
          } catch {
            // Skip malformed JSONL line
          }
        }
      }
    }
  }
}
