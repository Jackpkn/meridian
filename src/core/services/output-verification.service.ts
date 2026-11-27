import type { InvestorContext } from "../domain/investor";
import type {
  CriticReview,
  UnverifiedClaim,
  VerificationReceipt,
  VerifiedClaimMatch,
} from "../domain/verification";
import { DataQualityGuardService } from "./data-quality-guard.service";

interface PoolNumber {
  value: number;
  toolName: string;
  fieldPath: string;
}

const URL_REGEX = /https?:\/\/[^\s)\]>,"'`]+/g;
const CURRENCY_REGEX =
  /(?<!\w)[+-]?\$(\d[\d,]*(?:\.\d+)?)(?:\s+(trillion|billion|million|thousand)\b|([TBMKtbmk])(?![\w-]))?/gi;
const PERCENT_REGEX = /(?<!\w)([+-]?\d+(?:\.\d+)?)%/g;
const BPS_REGEX = /(?<!\w)([+-]?\d+(?:\.\d+)?)\s*(?:bps|basis\s+points?)\b/gi;

function scaleSuffix(suffix?: string): number {
  const s = (suffix || "").trim().toLowerCase();
  if (s === "t" || s === "trillion") return 1e12;
  if (s === "b" || s === "billion") return 1e9;
  if (s === "m" || s === "million") return 1e6;
  if (s === "k" || s === "thousand") return 1e3;
  return 1;
}

function normalizeUrl(raw: string): string {
  return raw.replace(/[.,;:!?]+$/, "").replace(/\/+$/, "").toLowerCase();
}

function collectGroundTruth(
  val: unknown,
  toolName: string,
  fieldPath: string,
  numbers: PoolNumber[],
  urls: Set<string>,
  depth = 0
): void {
  if (depth > 8 || val === null || val === undefined) return;
  if (typeof val === "number" && Number.isFinite(val)) {
    numbers.push({ value: val, toolName, fieldPath });
    // Common financial unit equivalences (e.g. 0.42 pct pts <-> 42 bps; ratio 0.556 <-> 55.6%)
    if (Math.abs(val) > 0 && Math.abs(val) <= 10) {
      numbers.push({ value: Number((val * 100).toFixed(4)), toolName, fieldPath: `${fieldPath} (x100)` });
    }
    return;
  }
  if (typeof val === "string") {
    const foundUrls = val.match(URL_REGEX);
    if (foundUrls) {
      for (const u of foundUrls) urls.add(normalizeUrl(u));
    }
    return;
  }
  if (Array.isArray(val)) {
    val.slice(0, 80).forEach((item, idx) =>
      collectGroundTruth(item, toolName, `${fieldPath}[${idx}]`, numbers, urls, depth + 1)
    );
    return;
  }
  if (typeof val === "object") {
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      collectGroundTruth(v, toolName, fieldPath ? `${fieldPath}.${k}` : k, numbers, urls, depth + 1);
    }
  }
}

function matchesPool(
  candidate: number,
  pool: PoolNumber[]
): PoolNumber | null {
  const absCand = Math.abs(candidate);
  for (const entry of pool) {
    const absEntry = Math.abs(entry.value);
    const diff = Math.abs(absCand - absEntry);
    const relTol = Math.max(0.11, absEntry * 0.02); // 2.0% rounding tolerance (e.g. $215.94B vs $216B or -10.98% vs -11.0%)
    if (diff <= relTol) {
      return entry;
    }
  }
  return null;
}

/**
 * Deterministic Post-Generation Verifier (zero LLM calls, zero hallucinations):
 * Cross-checks every $, %, bps figure and URL written in the final answer against
 * the actual live tool outputs, investor structured profile, and user prompt.
 */
export class OutputVerificationService {
  constructor(private readonly qualityGuard = new DataQualityGuardService()) {}

  verify(params: {
    responseText: string;
    userPrompt: string;
    investorContext: InvestorContext;
    toolOutputs: Array<{ toolName: string; output: unknown }>;
    criticReview?: CriticReview | null;
  }): VerificationReceipt {
    const pool: PoolNumber[] = [];
    const allowedUrls = new Set<string>();

    // 1. Seed grounding pool with investor's authoritative structured profile & cash flow
    collectGroundTruth(
      { profile: params.investorContext.profile, cashFlow: params.investorContext.cashFlow },
      "investor_profile",
      "investor",
      pool,
      allowedUrls
    );

    // 2. Seed with every numeric value & URL returned by live tools executed in this turn
    for (const { toolName, output } of params.toolOutputs) {
      collectGroundTruth(output, toolName, "", pool, allowedUrls);
    }

    // 3. Seed with numbers the user explicitly asked about in the prompt (e.g. "$50,000", "8%")
    for (const m of params.userPrompt.matchAll(CURRENCY_REGEX)) {
      const n = Number(m[1].replace(/,/g, "")) * scaleSuffix(m[2] || m[3]);
      if (Number.isFinite(n)) pool.push({ value: n, toolName: "user_prompt", fieldPath: "prompt" });
    }
    for (const m of params.userPrompt.matchAll(PERCENT_REGEX)) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) pool.push({ value: n, toolName: "user_prompt", fieldPath: "prompt" });
    }

    // 4. Extract & verify every financial claim from the final assistant response
    const verifiedMatches: VerifiedClaimMatch[] = [];
    const unverifiedClaims: UnverifiedClaim[] = [];
    const seenRaw = new Set<string>();

    const checkNumeric = (
      rawText: string,
      value: number,
      kind: VerifiedClaimMatch["kind"]
    ) => {
      const key = `${kind}:${rawText}`;
      if (seenRaw.has(key) || !Number.isFinite(value)) return;
      seenRaw.add(key);

      // Ignore trivial 0% / 100% conceptual bounds
      if (kind === "percent" && (value === 0 || value === 100)) return;

      const hit = matchesPool(value, pool);
      if (hit) {
        verifiedMatches.push({
          rawText,
          numericValue: value,
          kind,
          matchedTool: hit.toolName,
          matchedPath: hit.fieldPath || "value",
          matchedValue: hit.value,
        });
      } else {
        unverifiedClaims.push({
          rawText,
          kind,
          reason: `Figure '${rawText}' did not match any tool output or investor profile value in this turn.`,
        });
      }
    };

    for (const m of params.responseText.matchAll(CURRENCY_REGEX)) {
      const rawNum = Number(m[1].replace(/,/g, ""));
      const signed = m[0].startsWith("-") ? -rawNum : rawNum;
      checkNumeric(m[0].trim(), signed * scaleSuffix(m[2] || m[3]), "currency");
    }

    for (const m of params.responseText.matchAll(PERCENT_REGEX)) {
      checkNumeric(m[0].trim(), Number(m[1]), "percent");
    }

    for (const m of params.responseText.matchAll(BPS_REGEX)) {
      checkNumeric(m[0].trim(), Number(m[1]), "bps");
    }

    // 5. Verify every cited URL against tool-returned URLs (catches fabricated citations)
    const citedUrls = params.responseText.match(URL_REGEX) ?? [];
    for (const rawUrl of citedUrls) {
      const norm = normalizeUrl(rawUrl);
      if (seenRaw.has(`url:${norm}`)) continue;
      seenRaw.add(`url:${norm}`);

      const urlMatched = Array.from(allowedUrls).some(
        (a) => a === norm || a.startsWith(norm) || norm.startsWith(a)
      );
      if (!urlMatched) {
        unverifiedClaims.push({
          rawText: rawUrl,
          kind: "url",
          reason: "Cited URL was not returned by any verified tool in this turn.",
        });
      }
    }

    const totalClaimsChecked = verifiedMatches.length + unverifiedClaims.length;
    const groundingRatePct =
      totalClaimsChecked === 0
        ? 100
        : Number(((verifiedMatches.length / totalClaimsChecked) * 100).toFixed(1));

    const hasFabricatedUrl = unverifiedClaims.some((u) => u.kind === "url");
    const status: VerificationReceipt["status"] =
      hasFabricatedUrl || (totalClaimsChecked > 0 && groundingRatePct < 70)
        ? "ungrounded"
        : unverifiedClaims.length === 0 || groundingRatePct >= 95
          ? "verified"
          : "partial";

    const dataQualityWarnings = this.qualityGuard.inspectToolPayloads(params.toolOutputs);

    // Collect deduplicated primary/official source URLs from tools for one-click auditability
    const primarySourceUrls = Array.from(allowedUrls)
      .filter((u) =>
        /(fred\.stlouisfed\.org|sec\.gov|federalreserve\.gov|ecb\.europa\.eu|bls\.gov|bankofengland\.co\.uk|reuters\.com|ft\.com|bloomberg\.com|wsj\.com|gold\.org)/.test(
          u
        )
      )
      .slice(0, 10);

    return {
      status,
      groundingRatePct,
      totalClaimsChecked,
      verifiedCount: verifiedMatches.length,
      verifiedMatches: verifiedMatches.slice(0, 25),
      unverifiedClaims: unverifiedClaims.slice(0, 15),
      primarySourceUrls,
      dataQualityWarnings,
      criticReview: params.criticReview ?? null,
      checkedAt: new Date().toISOString(),
    };
  }
}
