import type {
  CreateInvestorInput,
  InvestorContext,
  InvestorProfile,
} from "../domain/investor";
import type {
  ApprovalRequest,
  AuditEntry,
  ChatMessage,
  ResearchThread,
  ToolExecution,
} from "../domain/conversation";
import type { Playbook } from "../domain/intelligence";

export interface InvestorRepositoryPort {
  listProfiles(): InvestorProfile[];
  findByIdOrSlug(idOrSlug: string): InvestorProfile | null;
  loadContext(idOrSlug: string, threadId?: string): InvestorContext | null;
  saveProfile?(profile: InvestorProfile): InvestorProfile;
  createInvestor?(input: CreateInvestorInput): InvestorProfile;
  deleteInvestor?(idOrSlug: string): boolean;
}

export interface MemoryWriteInput {
  investorSlug: string;
  section:
    | "working_memory"
    | "skills_rule"
    | "preferences_update"
    | "goals_update"
    | "research_note"
    | "period_review"
    | "session_short_term";
  noteText: string;
  period?: string;
  threadId?: string;
  actorLabel?: string;
}

export interface MemoryStorePort {
  readLivingMemory(investorSlug: string): string;
  writeLivingMemory(investorSlug: string, markdown: string): string;
  appendMemory(input: MemoryWriteInput): { updatedFiles: string[]; summary: string };
  readPeriodLog(investorSlug: string): string;
  readSessionNotes(investorSlug: string, threadId: string): string;
  readWorkspaceFile(
    investorSlug: string,
    relativePath: string
  ): { filePath: string; content: string; truncated: boolean };
  saveUploadedFile(
    investorSlug: string,
    fileName: string,
    content: string
  ): { relativePath: string; byteSize: number };
  writeAuditManifest(input: {
    investorSlug: string;
    action: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }): string;
}

export interface ConversationStorePort {
  listThreads(investorId?: string): ResearchThread[];
  getThread(threadId: string): ResearchThread | null;
  createThread(investorId: string, title: string): ResearchThread;
  updateThread(
    threadId: string,
    patch: Partial<Pick<ResearchThread, "title" | "pinned" | "status" | "lastPromptPreview" | "lastActivityAt" | "turnCount" | "activeLock">>
  ): ResearchThread | null;
  deleteThread(threadId: string): boolean;

  listMessages(threadId: string): ChatMessage[];
  appendMessage(investorId: string, message: ChatMessage): void;

  listToolExecutions(threadId: string): ToolExecution[];
  upsertToolExecution(investorId: string, exec: ToolExecution): void;

  listApprovals(threadId?: string): ApprovalRequest[];
  getApproval(approvalId: string): ApprovalRequest | null;
  upsertApproval(approval: ApprovalRequest): void;

  listPlaybooks(): Playbook[];
  addPlaybook(playbook: Playbook): void;

  listAudit(limit?: number): AuditEntry[];
  appendAudit(entry: AuditEntry): void;
}
