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
  /(?<!\w)([+-]?)\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s+(trillion|billion|million|thousand)\b|([TBMKtbmk])(?![\w-]))?/gi;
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

function parseCurrencyMatch(m: RegExpMatchArray): number {
  const sign = m[1] === "-" ? -1 : 1;
  const whole = m[2].replace(/,/g, "");
  const dec = m[3] ? `.${m[3]}` : "";
  const scale = scaleSuffix(m[4] || m[5]);
  return sign * Number(`${whole}${dec}`) * scale;
}

function harvestNumbersFromText(
  text: string | undefined,
  toolName: string,
  fieldPath: string,
  pool: PoolNumber[]
): void {
  if (!text) return;
  for (const m of text.matchAll(CURRENCY_REGEX)) {
    const n = parseCurrencyMatch(m);
    if (Number.isFinite(n)) pool.push({ value: n, toolName, fieldPath });
  }
  for (const m of text.matchAll(PERCENT_REGEX)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) pool.push({ value: n, toolName, fieldPath });
  }
  for (const m of text.matchAll(BPS_REGEX)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) pool.push({ value: n, toolName, fieldPath });
  }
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

/**
 * Finds the mathematically closest match in the verified pool rather than the first fuzzy hit:
 * ranks by relative distance first, then exact sign agreement, then live tool provenance.
 */
function matchesPool(
  candidate: number,
  pool: PoolNumber[]
): PoolNumber | null {
  const absCand = Math.abs(candidate);
  let bestEntry: PoolNumber | null = null;
  let bestScore = Infinity;

  for (const entry of pool) {
    const absEntry = Math.abs(entry.value);
    const diff = Math.abs(absCand - absEntry);
    const relTol = Math.max(0.08, absEntry * 0.015);
    if (diff > relTol) continue;

    const relErr = diff / Math.max(1, absEntry);
    const signPenalty =
      candidate !== 0 && entry.value !== 0 && Math.sign(candidate) !== Math.sign(entry.value)
        ? 0.05
        : 0;
    const provenanceTieBreaker =
      entry.toolName === "investor_profile" || entry.toolName === "investor_policy"
        ? 0.002
        : 0;
    const score = relErr + signPenalty + provenanceTieBreaker;

    if (score < bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }
  return bestEntry;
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

    // 1. Seed grounding pool with investor's authoritative structured profile, cash flow & policy files
    collectGroundTruth(
      { profile: params.investorContext.profile, cashFlow: params.investorContext.cashFlow },
      "investor_profile",
      "investor",
      pool,
      allowedUrls
    );
    harvestNumbersFromText(
      params.investorContext.profile.nextReviewTrigger,
      "investor_policy",
      "nextReviewTrigger",
      pool
    );
    harvestNumbersFromText(
      params.investorContext.investorProfileMarkdown,
      "investor_policy",
      "investor_profile.md",
      pool
    );
    harvestNumbersFromText(
      params.investorContext.goalsMarkdown,
      "investor_policy",
      "goals.md",
      pool
    );
    harvestNumbersFromText(
      params.investorContext.preferencesMarkdown,
      "investor_policy",
      "preferences.md",
      pool
    );
    harvestNumbersFromText(
      params.investorContext.skillsMarkdown,
      "investor_policy",
      "skills.md",
      pool
    );

    // 2. Seed with every numeric value & URL returned by live tools executed in this turn
    for (const { toolName, output } of params.toolOutputs) {
      collectGroundTruth(output, toolName, "", pool, allowedUrls);
    }

    // 3. Seed with numbers the user explicitly asked about in the prompt (e.g. "$50,000", "8%")
    harvestNumbersFromText(params.userPrompt, "user_prompt", "prompt", pool);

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
      checkNumeric(m[0].trim(), parseCurrencyMatch(m), "currency");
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
