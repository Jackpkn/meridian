import { eq } from "drizzle-orm";
import type {
  ApprovalRequest,
  AuditEntry,
  ChatMessage,
  ResearchThread,
} from "@/core/domain/conversation";
import type { Playbook } from "@/core/domain/intelligence";
import type { InvestorProfile } from "@/core/domain/investor";
import type { ResearchDecision } from "@/core/domain/knowledge-loop";
import type { RunSnapshot } from "@/core/domain/run-snapshot";
import { getDb, isPostgresConfigured } from "./client";
import {
  approvals,
  auditLogs,
  decisionLedger,
  investors,
  playbooks,
  researchThreads,
  runSnapshots,
  threadMessages,
} from "./schema";

/**
 * Optional PostgreSQL Drizzle Write-Through Bridge:
 * - Zero overhead when `DATABASE_URL` is unset (local JSONL mode stays fast & zero-config).
 * - When `DATABASE_URL` is set (Postgres / Neon / Supabase / Docker), asynchronously mirrors
 *   every investor, thread, message, approval, audit log, playbook, decision, and frozen
 *   snapshot into PostgreSQL via Drizzle ORM with safe conflict handling.
 */
export class PostgresSyncBridge {
  get enabled(): boolean {
    return isPostgresConfigured();
  }

  private runSafely(task: () => Promise<void>): void {
    if (!this.enabled) return;
    void task().catch(() => {
      // Non-fatal: local store already persisted the write; DB can reconcile on next boot
    });
  }

  syncInvestor(profile: InvestorProfile, skillsMarkdown = ""): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(investors)
        .values({
          id: profile.investorId,
          slug: profile.slug,
          displayName: profile.displayName,
          riskProfile: profile.riskProfile,
          horizon: profile.horizon,
          profileJson: profile,
          skillsMarkdown,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: investors.id,
          set: {
            slug: profile.slug,
            displayName: profile.displayName,
            riskProfile: profile.riskProfile,
            horizon: profile.horizon,
            profileJson: profile,
            skillsMarkdown,
            updatedAt: new Date(),
          },
        });
    });
  }

  deleteInvestor(investorId: string): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db.delete(investors).where(eq(investors.id, investorId));
    });
  }

  syncThread(thread: ResearchThread): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(researchThreads)
        .values({
          id: thread.id,
          investorId: thread.investorId,
          title: thread.title,
          status: thread.status,
          pinned: Boolean(thread.pinned),
          turnCount: thread.turnCount,
          lastActivityAt: new Date(thread.lastActivityAt),
        })
        .onConflictDoUpdate({
          target: researchThreads.id,
          set: {
            title: thread.title,
            status: thread.status,
            pinned: Boolean(thread.pinned),
            turnCount: thread.turnCount,
            lastActivityAt: new Date(thread.lastActivityAt),
          },
        });
    });
  }

  deleteThread(threadId: string): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db.delete(researchThreads).where(eq(researchThreads.id, threadId));
    });
  }

  syncMessage(investorId: string, message: ChatMessage): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(threadMessages)
        .values({
          id: message.id,
          threadId: message.threadId,
          investorId,
          role: message.role,
          payloadJson: message,
          createdAt: new Date(message.createdAt),
        })
        .onConflictDoNothing();
    });
  }

  syncApproval(approval: ApprovalRequest): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(approvals)
        .values({
          id: approval.id,
          threadId: approval.threadId,
          investorId: approval.investorId,
          state: approval.state,
          actionTitle: approval.actionTitle,
          payloadJson: approval,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: approvals.id,
          set: {
            state: approval.state,
            payloadJson: approval,
            updatedAt: new Date(),
          },
        });
    });
  }

  syncAudit(entry: AuditEntry): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(auditLogs)
        .values({
          id: entry.id,
          actorRole: entry.actorRole,
          investorId: entry.investorId ?? null,
          action: entry.action,
          metadata: entry.metadata,
          createdAt: new Date(entry.createdAt),
        })
        .onConflictDoNothing();
    });
  }

  syncPlaybook(pb: Playbook): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(playbooks)
        .values({
          id: pb.id,
          title: pb.title,
          category: pb.category,
          description: pb.description,
          template: pb.template,
          updatedAt: new Date(pb.updatedAt),
        })
        .onConflictDoUpdate({
          target: playbooks.id,
          set: {
            title: pb.title,
            category: pb.category,
            description: pb.description,
            template: pb.template,
            updatedAt: new Date(pb.updatedAt),
          },
        });
    });
  }

  syncDecision(dec: ResearchDecision): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(decisionLedger)
        .values({
          id: dec.decisionId,
          investorId: dec.investorId,
          symbol: dec.symbol,
          action: dec.action,
          expectedDirection: dec.expectedDirection,
          confidence: dec.confidence,
          entryPrice: dec.entryPrice,
          horizonDays: dec.horizonDays,
          thesis: dec.thesis,
          keyDrivers: dec.keyDrivers,
          invalidationCondition: dec.invalidationCondition,
          weightsUsed: dec.weightsUsed,
          outcomeStatus: dec.outcomeStatus,
          realizedReturnPct: dec.realizedReturnPct ?? null,
          brierScore: dec.brierScore ?? null,
          userFeedback: dec.userFeedback ?? null,
          createdAt: new Date(dec.createdAt),
          evaluatedAt: dec.evaluatedAt ? new Date(dec.evaluatedAt) : null,
        })
        .onConflictDoUpdate({
          target: decisionLedger.id,
          set: {
            outcomeStatus: dec.outcomeStatus,
            realizedReturnPct: dec.realizedReturnPct ?? null,
            brierScore: dec.brierScore ?? null,
            userFeedback: dec.userFeedback ?? null,
            evaluatedAt: dec.evaluatedAt ? new Date(dec.evaluatedAt) : null,
          },
        });
    });
  }

  syncSnapshot(snap: RunSnapshot): void {
    this.runSafely(async () => {
      const db = getDb();
      if (!db) return;
      await db
        .insert(runSnapshots)
        .values({
          id: snap.snapshotId,
          runId: snap.runId,
          threadId: snap.threadId,
          investorId: snap.investorId,
          question: snap.question,
          marketDataAsOf: snap.marketDataAsOf,
          investorProfileAsOf: snap.investorProfileAsOf,
          modelProvider: snap.modelProvider,
          promptHash: snap.promptHash,
          toolsExecuted: snap.toolsExecuted,
          sourceUrls: snap.sourceUrls,
          verificationStatus: snap.verificationStatus,
          groundingRatePct: snap.groundingRatePct,
          criticVerdict: snap.criticVerdict,
          dataQualityWarnings: snap.dataQualityWarnings,
          createdAt: new Date(snap.researchTimestamp),
        })
        .onConflictDoNothing();
    });
  }
}
