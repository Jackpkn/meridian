import { NextRequest, NextResponse } from "next/server";
import { SubmitPromptSchema } from "@/core/domain/conversation";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour sliding window
const MAX_RUNS_PER_HOUR = Math.max(
  5,
  Number(process.env.MERIDIAN_MAX_RUNS_PER_HOUR || 25)
);

const rateBuckets = new Map<string, number[]>();

function checkIpRateLimit(req: NextRequest): { allowed: boolean; retryAfterSec: number } {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "local";
  if (ip === "local" || ip === "127.0.0.1" || ip === "::1") {
    return { allowed: true, retryAfterSec: 0 };
  }
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const recent = (rateBuckets.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= MAX_RUNS_PER_HOUR) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(60, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    rateBuckets.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const limit = checkIpRateLimit(req);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "RATE_LIMITED",
        message: `Public demo rate limit reached (${MAX_RUNS_PER_HOUR} AI runs/hour per IP). Please retry in ${Math.ceil(limit.retryAfterSec / 60)} min.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  const { threadId } = await context.params;
  const role = resolveRequestRole(req);
  const parsed = SubmitPromptSchema.safeParse(await req.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message },
      { status: 400 }
    );
  }

  const { conversations, orchestrator } = getContainer();
  const thread = conversations.getThread(threadId);
  if (!thread) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  try {
    const result = await orchestrator.submitPrompt({
      investorId: thread.investorId,
      threadId,
      text: parsed.data.text,
      role,
    });
    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to start run";
    const status = msg.startsWith("FORBIDDEN")
      ? 403
      : msg.startsWith("THREAD_LOCKED")
        ? 409
        : 400;
    return NextResponse.json({ error: "RUN_ERROR", message: msg }, { status });
  }
}
