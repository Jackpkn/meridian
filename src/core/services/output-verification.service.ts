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
  kind: "currency" | "percent" | "bps" | "scalar" | "any";
  symbol?: string;
  /** Additional valid asset/macro aliases (e.g. DTWEXBGS -> DXY/USD alongside targetSymbol GLD). */
  symbolAliases?: string[];
  currency?: string;
  toolName: string;
  fieldPath: string;
}

const MACRO_SYMBOL_ALIASES: Record<string, string[]> = {
  DTWEXBGS: ["DTWEXBGS", "DXY", "USD", "UUP"],
  DFII10: ["DFII10", "TIPS"],
  BAMLH0A0HYM2: ["BAMLH0A0HYM2", "HYG", "OAS"],
  DGS2: ["DGS2", "SHY"],
  DGS10: ["DGS10", "TLT", "TNX"],
  T10YIE: ["T10YIE"],
  VIXCLS: ["VIXCLS", "VIX"],
  DCOILWTICO: ["DCOILWTICO", "WTI", "USO"],
  DEXJPUS: ["DEXJPUS", "USDJPY", "JPY"],
};

const NEGATIVE_DIRECTION_CUE_REGEX =
  /\b(?:drop(?:ped|s|ping)?|fell|fall(?:ing|s)?|declin(?:ed|es|ing)?|down|loss(?:es)?|drawdown|plung(?:ed|es|ing)?|slid(?:e|es|ing)?|slipp(?:ed|ing)|tumbl(?:ed|ing)|crash(?:ed|ing)?|headwind|negative|deficit|drag|minus|shed|retreat(?:ed|ing)?|lower|pullback|sell-?off|impact|correction|dip)\b/i;

const URL_REGEX = /https?:\/\/[^\s)\]>,"'`]+/g;
const CURRENCY_REGEX =
  /(?<!\w)([+-]?)\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s+(trillion|billion|million|thousand)\b|([TBMKtbmk])(?![\w-]))?/gi;
const PERCENT_REGEX = /(?<!\w)([+-]?\d+(?:\.\d+)?)%/g;
const BPS_REGEX = /(?<!\w)([+-]?\d+(?:\.\d+)?)\s*(?:bps|basis\s+points?)\b/gi;

function inferPoolKind(fieldPath: string): PoolNumber["kind"] {
  const lower = fieldPath.toLowerCase();
  if (/bps|basis/.test(lower)) return "bps";
  // Check explicit dimensionless / statistical scalars before general keywords (e.g. effectiveWeights, pValue, factorScores)
  if (
    /factorscores|effectiveweights|pvalue|zscore|tstat|fstat|r2|rsquared|sharpe|sortino|brier|gatenumber/.test(
      lower
    )
  ) {
    return "scalar";
  }
  if (/pct|percent|margin|rate|yield|weight|drawdown|return|vol|var|cvar|growth|apr|spread|oas/.test(lower)) {
    return "percent";
  }
  if (
    /usd|dollar|cash|income|price|close|high|low|amount|budget|headroom|drag|fee|debt|revenue|balance|payment|surplus|outflow|living|savings|reserves|gain|loss|cost|value/.test(
      lower
    )
  ) {
    return "currency";
  }
  if (/delta|move|change/.test(lower)) {
    return "percent";
  }
  // Remaining dimensionless counts, horizons, and scores MUST NOT verify currency or percent claims
  if (
    /score|count|tranche|month|year|day|hour|share|qty|quantity|rank|window|period|lag|obs|sample|length|beta|corr|horizon|ratio/.test(
      lower
    )
  ) {
    return "scalar";
  }
  return "any";
}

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
    if (Number.isFinite(n)) {
      pool.push({ value: n, kind: "currency", currency: "USD", toolName, fieldPath });
    }
  }
  for (const m of text.matchAll(PERCENT_REGEX)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) pool.push({ value: n, kind: "percent", toolName, fieldPath });
  }
  for (const m of text.matchAll(BPS_REGEX)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) pool.push({ value: n, kind: "bps", toolName, fieldPath });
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
  depth = 0,
  ctxMeta?: { symbol?: string; symbolAliases?: string[]; currency?: string }
): void {
  if (depth > 8 || val === null || val === undefined) return;
  if (typeof val === "number" && Number.isFinite(val)) {
    const inferredKind = inferPoolKind(fieldPath);
    numbers.push({
      value: val,
      kind: inferredKind,
      symbol: ctxMeta?.symbol,
      symbolAliases: ctxMeta?.symbolAliases,
      currency: ctxMeta?.currency,
      toolName,
      fieldPath,
    });
    // Exact unit conversions (never allow raw 15 bps to falsely verify 15%!)
    if (inferredKind === "bps" && val !== 0) {
      numbers.push({
        value: Number((val / 100).toFixed(4)),
        kind: "percent",
        symbol: ctxMeta?.symbol,
        symbolAliases: ctxMeta?.symbolAliases,
        currency: ctxMeta?.currency,
        toolName,
        fieldPath: `${fieldPath} (/100 to %)`,
      });
    } else if (inferredKind === "percent" && Math.abs(val) > 0 && Math.abs(val) <= 25) {
      numbers.push({
        value: Number((val * 100).toFixed(4)),
        kind: "bps",
        symbol: ctxMeta?.symbol,
        symbolAliases: ctxMeta?.symbolAliases,
        currency: ctxMeta?.currency,
        toolName,
        fieldPath: `${fieldPath} (x100 to bps)`,
      });
    } else if (
      inferredKind === "scalar" &&
      Math.abs(val) > 0 &&
      Math.abs(val) <= 1 &&
      /pvalue|r2|rsquared|corr|effectiveweights|ratio/i.test(fieldPath)
    ) {
      numbers.push({
        value: Number((val * 100).toFixed(4)),
        kind: "percent",
        symbol: ctxMeta?.symbol,
        symbolAliases: ctxMeta?.symbolAliases,
        currency: ctxMeta?.currency,
        toolName,
        fieldPath: `${fieldPath} (x100 to %)`,
      });
    } else if (inferredKind === "any" && Math.abs(val) > 0 && Math.abs(val) <= 1) {
      numbers.push({
        value: Number((val * 100).toFixed(4)),
        kind: "percent",
        symbol: ctxMeta?.symbol,
        symbolAliases: ctxMeta?.symbolAliases,
        currency: ctxMeta?.currency,
        toolName,
        fieldPath: `${fieldPath} (x100 to %)`,
      });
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
      collectGroundTruth(item, toolName, `${fieldPath}[${idx}]`, numbers, urls, depth + 1, ctxMeta)
    );
    return;
  }
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const rawSym =
      typeof rec.requestedSymbol === "string"
        ? rec.requestedSymbol
        : typeof rec.targetSymbol === "string"
          ? rec.targetSymbol
          : typeof rec.symbol === "string"
            ? rec.symbol
            : typeof rec.ticker === "string"
              ? rec.ticker
              : undefined;
    const rawFactorId =
      typeof rec.factorId === "string"
        ? rec.factorId.toUpperCase()
        : typeof rec.seriesId === "string"
          ? rec.seriesId.toUpperCase()
          : undefined;
    const rawCurr =
      typeof rec.currency === "string"
        ? rec.currency
        : typeof rec.baseCurrency === "string"
          ? rec.baseCurrency
          : undefined;

    const mergedAliases = new Set<string>(ctxMeta?.symbolAliases ?? []);
    if (rawSym) mergedAliases.add(rawSym.toUpperCase());
    if (rawFactorId) {
      mergedAliases.add(rawFactorId);
      for (const alias of MACRO_SYMBOL_ALIASES[rawFactorId] ?? []) {
        mergedAliases.add(alias);
      }
    }
    const primarySym = rawSym ? rawSym.toUpperCase() : ctxMeta?.symbol;
    if (primarySym) mergedAliases.add(primarySym);

    const nextMeta = {
      symbol: primarySym,
      symbolAliases: mergedAliases.size > 0 ? Array.from(mergedAliases) : undefined,
      currency: rawCurr ? rawCurr.toUpperCase() : ctxMeta?.currency,
    };
    for (const [k, v] of Object.entries(rec)) {
      collectGroundTruth(
        v,
        toolName,
        fieldPath ? `${fieldPath}.${k}` : k,
        numbers,
        urls,
        depth + 1,
        nextMeta
      );
    }
  }
}

function kindsCompatible(
  claimKind: VerifiedClaimMatch["kind"],
  poolKind: PoolNumber["kind"]
): boolean {
  if (poolKind === "scalar") return false;
  if (poolKind === "any") return true;
  return claimKind === poolKind;
}

/**
 * Context-bound numeric provenance matcher:
 * Checks unit/kind compatibility (currency vs % vs bps), enforces entity/symbol attribution
 * when the surrounding sentence names a specific asset from the tool pool (catching misattributed
 * figures like claiming GLD fell -14.06% when -14.06% belongs strictly to NVDA), and ranks by
 * closest relative distance + exact sign agreement.
 */
function matchesPool(
  candidate: number,
  claimKind: VerifiedClaimMatch["kind"],
  pool: PoolNumber[],
  contextSymbols: string[],
  allowNegatedUnsigned = false
): { match: PoolNumber | null; mismatchReason?: string } {
  const absCand = Math.abs(candidate);
  let bestEntry: PoolNumber | null = null;
  let bestScore = Infinity;
  let wrongSymbolCandidate: PoolNumber | null = null;

  for (const entry of pool) {
    if (!kindsCompatible(claimKind, entry.kind)) continue;
    const absEntry = Math.abs(entry.value);
    const diff = Math.abs(absCand - absEntry);
    const relTol = Math.max(0.08, absEntry * 0.015);
    if (diff > relTol) continue;

    // Enforce sign discipline so a negative return (e.g. Nasdaq -11.2%) can NEVER verify
    // an unrelated positive portfolio weight (+11.2% gold allocation), while still permitting
    // natural prose like "dropped by 10.62%" to match -10.62%.
    if (candidate !== 0 && entry.value !== 0) {
      if (candidate < 0 && entry.value > 0) continue;
      if (candidate > 0 && entry.value < 0 && !allowNegatedUnsigned) continue;
    }

    // If the claim sentence explicitly names 1 specific tracked asset (e.g. GLD)
    // and this tool figure belongs strictly to a DIFFERENT asset (e.g. NVDA), reject cross-asset confusion!
    const entrySyms = entry.symbolAliases ?? (entry.symbol ? [entry.symbol] : []);
    const hasExplicitMismatch =
      contextSymbols.length === 1 &&
      entrySyms.length > 0 &&
      !entrySyms.includes(contextSymbols[0]) &&
      entry.toolName !== "investor_profile" &&
      entry.toolName !== "investor_policy" &&
      entry.toolName !== "user_prompt";

    if (hasExplicitMismatch) {
      if (!wrongSymbolCandidate) wrongSymbolCandidate = entry;
      continue;
    }

    const relErr = diff / Math.max(1, absEntry);
    const signPenalty =
      candidate !== 0 && entry.value !== 0 && Math.sign(candidate) !== Math.sign(entry.value)
        ? 0.05
        : 0;
    const symbolBonus =
      entrySyms.some((s) => contextSymbols.includes(s)) ? -0.005 : 0;
    const provenanceTieBreaker =
      entry.toolName === "investor_profile" || entry.toolName === "investor_policy"
        ? 0.002
        : 0;
    const score = relErr + signPenalty + provenanceTieBreaker + symbolBonus;

    if (score < bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestEntry) return { match: bestEntry };
  if (wrongSymbolCandidate) {
    return {
      match: null,
      mismatchReason: `Context mismatch: figure matches ${wrongSymbolCandidate.symbol} (${wrongSymbolCandidate.toolName}.${wrongSymbolCandidate.fieldPath}), not ${contextSymbols[0]}.`,
    };
  }
  return { match: null };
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

    // Build set of tracked asset symbols present in this turn's tool outputs for context binding
    const trackedToolSymbols = Array.from(
      new Set(
        pool
          .map((p) => p.symbol)
          .filter(
            (s): s is string =>
              typeof s === "string" && s.length >= 2 && s !== "CASH"
          )
      )
    );

    const extractNearbySymbols = (matchIndex: number, matchLen: number): string[] => {
      if (trackedToolSymbols.length === 0) return [];
      const start = Math.max(0, matchIndex - 70);
      const end = Math.min(params.responseText.length, matchIndex + matchLen + 45);
      const snippet = params.responseText.slice(start, end);
      // Restrict to current sentence/clause (without breaking on decimal dots) so neighboring bullets don't bleed symbols
      const sentenceBounds = snippet.split(/(?:[\n!?]+|\.(?=\s|$))/);
      const relOffset = matchIndex - start;
      let cursor = 0;
      let activeClause = snippet;
      for (const seg of sentenceBounds) {
        if (relOffset >= cursor && relOffset <= cursor + seg.length + 1) {
          activeClause = seg;
          break;
        }
        cursor += seg.length + 1;
      }
      const proseOnly = activeClause.replace(URL_REGEX, " ");
      return trackedToolSymbols.filter((sym) =>
        new RegExp(`\\b${sym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(proseOnly)
      );
    };

    const checkNumeric = (
      rawText: string,
      value: number,
      kind: VerifiedClaimMatch["kind"],
      matchIndex: number
    ) => {
      const key = `${kind}:${rawText}`;
      if (seenRaw.has(key) || !Number.isFinite(value)) return;
      seenRaw.add(key);

      // Ignore trivial 0% / 100% conceptual bounds
      if (kind === "percent" && (value === 0 || value === 100)) return;

      const contextSymbols = extractNearbySymbols(matchIndex, rawText.length);
      const precedingWindow = params.responseText.slice(
        Math.max(0, matchIndex - 42),
        Math.min(params.responseText.length, matchIndex + rawText.length + 24)
      );
      const allowNegatedUnsigned = NEGATIVE_DIRECTION_CUE_REGEX.test(precedingWindow);
      const { match: hit, mismatchReason } = matchesPool(
        value,
        kind,
        pool,
        contextSymbols,
        allowNegatedUnsigned
      );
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
          reason:
            mismatchReason ??
            `Figure '${rawText}' did not match any compatible (${kind}) tool output or investor profile value in this turn.`,
        });
      }
    };

    for (const m of params.responseText.matchAll(CURRENCY_REGEX)) {
      checkNumeric(m[0].trim(), parseCurrencyMatch(m), "currency", m.index ?? 0);
    }

    for (const m of params.responseText.matchAll(PERCENT_REGEX)) {
      checkNumeric(m[0].trim(), Number(m[1]), "percent", m.index ?? 0);
    }

    for (const m of params.responseText.matchAll(BPS_REGEX)) {
      checkNumeric(m[0].trim(), Number(m[1]), "bps", m.index ?? 0);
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
