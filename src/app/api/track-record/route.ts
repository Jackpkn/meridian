import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { ResearchDecision } from "@/core/domain/knowledge-loop";
import { getContainer } from "@/infrastructure/container";
import { resolveRequestRole } from "@/infrastructure/http/role";

function summarizeDecisions(
  investorId: string,
  slug: string,
  displayName: string,
  riskProfile: string,
  decisions: ResearchDecision[]
) {
  const evaluated = decisions.filter((d) => d.brierScore !== null);
  const hits = evaluated.filter((d) => d.outcomeStatus === "correct");
  const directionalHitRatePct =
    evaluated.length > 0
      ? Number(((hits.length / evaluated.length) * 100).toFixed(1))
      : 0;
  const meanBrierScore =
    evaluated.length > 0
      ? Number(
          (
            evaluated.reduce((sum, d) => sum + (d.brierScore ?? 0), 0) /
            evaluated.length
          ).toFixed(4)
        )
      : null;

  const whatWorked = hits
    .filter(
      (d) =>
        (d.processQualityScore ?? 0) >= 65 &&
        d.quadrant !== "bad_process_lucky_outcome"
    )
    .flatMap((d) =>
      d.keyDrivers.map(
        (dr) =>
          `${d.symbol}: ${dr} (${(d.realizedReturnPct ?? 0) >= 0 ? "+" : ""}${d.realizedReturnPct}%)`
      )
    )
    .slice(0, 6);
  const whatFailed = evaluated
    .filter(
      (d) =>
        d.outcomeStatus === "incorrect" ||
        d.quadrant === "bad_process_lucky_outcome"
    )
    .flatMap((d) =>
      d.keyDrivers.map((dr) =>
        d.quadrant === "bad_process_lucky_outcome"
          ? `${d.symbol}: ${dr} (LUCKY OUTCOME / WEAK PROCESS — do not reinforce)`
          : `${d.symbol}: ${dr} (realized ${d.realizedReturnPct}%)`
      )
    )
    .slice(0, 6);

  const luckyCount = evaluated.filter(
    (d) => d.quadrant === "bad_process_lucky_outcome"
  ).length;
  const luckyWarning =
    luckyCount > 0
      ? ` Caution: ${luckyCount} winning call(s) had weak research process (lucky outcome — quarantined from reinforcement).`
      : "";

  const calibrationAssessment =
    meanBrierScore === null
      ? "No evaluated outcomes yet — log theses or click Re-Evaluate Live Outcomes."
      : meanBrierScore <= 0.18
        ? `Well-calibrated (mean Brier ${meanBrierScore}, hit rate ${directionalHitRatePct}%).${luckyWarning}`
        : meanBrierScore <= 0.25
          ? `Moderate calibration (mean Brier ${meanBrierScore}, hit rate ${directionalHitRatePct}%) — review driver weights.${luckyWarning}`
          : `Miscalibrated (mean Brier ${meanBrierScore}, hit rate ${directionalHitRatePct}%) — propose skills/weight recalibration via approval gate.${luckyWarning}`;

  return {
    investorId,
    slug,
    displayName,
    riskProfile,
    totalDecisions: decisions.length,
    evaluatedCount: evaluated.length,
    directionalHitRatePct,
    meanBrierScore,
    calibrationAssessment,
    whatWorked,
    whatFailed,
    decisions,
  };
}

export async function GET() {
  const { investors, decisionLedger } = getContainer();
  const profiles = investors.listProfiles();

  const scorecards = profiles.map((p) => {
    const decisions = decisionLedger.listDecisions(p.investorId);
    return summarizeDecisions(
      p.investorId,
      p.slug,
      p.displayName,
      p.riskProfile,
      decisions
    );
  });

  const allDecisions = scorecards.flatMap((s) => s.decisions);
  const allEvaluated = allDecisions.filter((d) => d.brierScore !== null);
  const allHits = allEvaluated.filter((d) => d.outcomeStatus === "correct");

  return NextResponse.json({
    aggregate: {
      totalDecisions: allDecisions.length,
      evaluatedCount: allEvaluated.length,
      directionalHitRatePct:
        allEvaluated.length > 0
          ? Number(((allHits.length / allEvaluated.length) * 100).toFixed(1))
          : 0,
      meanBrierScore:
        allEvaluated.length > 0
          ? Number(
              (
                allEvaluated.reduce((s, d) => s + (d.brierScore ?? 0), 0) /
                allEvaluated.length
              ).toFixed(4)
            )
          : null,
    },
    scorecards,
  });
}

const PostActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("evaluate"),
    investorId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal("feedback"),
    investorId: z.string().min(1),
    decisionId: z.string().min(1),
    feedback: z.string().min(1).max(1200),
  }),
]);

export async function POST(req: NextRequest) {
  const role = resolveRequestRole(req);
  if (role === "VIEWER") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Viewer role is read-only." },
      { status: 403 }
    );
  }

  const parsed = PostActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_BODY", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { investors, knowledgeLoop } = getContainer();

  if (parsed.data.action === "evaluate") {
    const targets = parsed.data.investorId
      ? [investors.findByIdOrSlug(parsed.data.investorId)].filter(
          (p): p is NonNullable<typeof p> => Boolean(p)
        )
      : investors.listProfiles();

    if (targets.length === 0) {
      return NextResponse.json({ error: "INVESTOR_NOT_FOUND" }, { status: 404 });
    }

    const evaluations = [];
    for (const profile of targets) {
      const ev = await knowledgeLoop.evaluateOutcomes({
        investorId: profile.investorId,
        investorName: profile.displayName,
      });
      evaluations.push({ investorId: profile.investorId, ...ev });
    }
    return NextResponse.json({ evaluations });
  }

  const profile = investors.findByIdOrSlug(parsed.data.investorId);
  if (!profile) {
    return NextResponse.json({ error: "INVESTOR_NOT_FOUND" }, { status: 404 });
  }

  try {
    const decision = knowledgeLoop.recordFeedback({
      investorId: profile.investorId,
      decisionId: parsed.data.decisionId,
      feedback: parsed.data.feedback,
    });
    return NextResponse.json({ decision });
  } catch (err) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: err instanceof Error ? err.message : String(err) },
      { status: 404 }
    );
  }
}
