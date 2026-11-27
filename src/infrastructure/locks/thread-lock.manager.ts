import * as crypto from "node:crypto";
import type { AdvisorRole, StreamEvent, ThreadLock } from "@/core/domain/conversation";
import type { ThreadLockPort } from "@/core/ports/agent";

const LOCK_TTL_MS = 120_000;
const MAX_RETAINED_RUNS = 60;
const MAX_EVENTS_PER_RUN = 2000;

export class ThreadLockManager implements ThreadLockPort {
  private readonly locks = new Map<string, ThreadLock>();
  private readonly eventLog = new Map<string, StreamEvent[]>();
  private readonly listeners = new Map<string, Set<(event: StreamEvent) => void>>();

  acquire(params: {
    threadId: string;
    runId: string;
    role: AdvisorRole;
  }): { acquired: true; lock: ThreadLock } | { acquired: false; holder: ThreadLock } {
    const existing = this.getLock(params.threadId);
    if (existing) {
      return { acquired: false, holder: existing };
    }
    const now = Date.now();
    const lock: ThreadLock = {
      runId: params.runId,
      role: params.role,
      lockToken: crypto.randomBytes(12).toString("hex"),
      acquiredAt: new Date(now).toISOString(),
      expiresAt: new Date(now + LOCK_TTL_MS).toISOString(),
    };
    this.locks.set(params.threadId, lock);
    return { acquired: true, lock };
  }

  release(threadId: string, lockToken: string): boolean {
    const existing = this.locks.get(threadId);
    if (!existing || existing.lockToken !== lockToken) return false;
    this.locks.delete(threadId);
    return true;
  }

  getLock(threadId: string): ThreadLock | null {
    const existing = this.locks.get(threadId);
    if (!existing) return null;
    if (Date.now() > new Date(existing.expiresAt).getTime()) {
      this.locks.delete(threadId);
      return null;
    }
    return existing;
  }

  publish(
    runId: string,
    partial: Omit<StreamEvent, "id" | "seq" | "timestamp">
  ): StreamEvent {
    const list = this.eventLog.get(runId) ?? [];
    const event: StreamEvent = {
      ...partial,
      id: `evt_${runId}_${list.length + 1}`,
      seq: list.length + 1,
      timestamp: new Date().toISOString(),
    };
    list.push(event);
    if (list.length > MAX_EVENTS_PER_RUN) {
      list.splice(0, list.length - MAX_EVENTS_PER_RUN);
    }
    // Refresh insertion order for bounded LRU eviction across runs
    this.eventLog.delete(runId);
    this.eventLog.set(runId, list);
    while (this.eventLog.size > MAX_RETAINED_RUNS) {
      const oldestRunId = this.eventLog.keys().next().value;
      if (!oldestRunId || oldestRunId === runId) break;
      this.eventLog.delete(oldestRunId);
    }

    const subs = this.listeners.get(runId);
    if (subs) {
      for (const fn of Array.from(subs)) {
        try {
          fn(event);
        } catch {
          // Isolate listener errors from other subscribers
        }
      }
    }
    return event;
  }

  subscribe(runId: string, listener: (event: StreamEvent) => void): () => void {
    const set = this.listeners.get(runId) ?? new Set();
    set.add(listener);
    this.listeners.set(runId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(runId);
    };
  }

  getEvents(runId: string): StreamEvent[] {
    return [...(this.eventLog.get(runId) ?? [])];
  }
}
