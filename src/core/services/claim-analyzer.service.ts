import { createHash } from "node:crypto";
import type {
  AtomicClaim,
  ClaimDirection,
  ClaimType,
  EvidenceConflict,
  LineageScore,
} from "../domain/evidence";
import type { AuditedLineage } from "../domain/market";

export interface RelevanceWeights {
  entity: number;
  time: number;
  mechanism: number;
  source: number;
  novelty: number;
}

export const DEFAULT_RELEVANCE_WEIGHTS: RelevanceWeights = {
  entity: 0.35,
  time: 0.25,
  mechanism: 0.2,
  source: 0.1,
  novelty: 0.1,
};

const SUBJECT_RULES: Array<{ subject: string; pattern: RegExp }> = [
  { subject: "gold_bullion", pattern: /\b(gold|bullion|xau|gld|iau|precious\s+metals?)\b/i },
  { subject: "real_yields_rates", pattern: /\b(real\s+yield|tips|treasury\s+yield|interest\s+rates?|fomc|fed\s+funds|rate\s+cut|rate\s+hike|bond\s+yield)\b/i },
  { subject: "us_dollar_fx", pattern: /\b(dollar|dxy|usd|yen|jpy|euro|eur|forex|currency|fx)\b/i },
  { subject: "inflation_cpi", pattern: /\b(inflation|cpi|pce|ppi|breakeven|prices?)\b/i },
  { subject: "crypto_digital", pattern: /\b(bitcoin|btc|ethereum|eth|crypto|solana|stablecoin|perpetual|funding\s+rate)\b/i },
  { subject: "etf_positioning_flows", pattern: /\b(etf\s+flow|outflow|inflow|margin|liquidation|open\s+interest|positioning|central\s+bank\s+buying)\b/i },
  { subject: "equities_semiconductors", pattern: /\b(nvidia|nvda|semiconductor|chip|ai\s+capex|earnings|guidance|nasdaq|s&p|export\s+restriction)\b/i },
  { subject: "energy_oil", pattern: /\b(oil|crude|wti|brent|opec|energy)\b/i },
];

const UP_PATTERN =
  /\b(rose|risen|rising|rises|surge[ds]?|jump(?:ed|s)?|climb(?:ed|s)?|gain(?:ed|s)?|higher|hawkish|hike[ds]?|tighten(?:ed|ing)?|expand(?:ed|ing)?|accelerat(?:ed|ing)|beat[s]?|stronger|strengthen(?:ed|ing)?|spik(?:ed|ing)|increas(?:ed|ing|es)|rebound(?:ed|ing)?)\b/i;

const DOWN_PATTERN =
  /\b(fell|fall(?:ing|s)?|drop(?:ped|s)?|slid|slump(?:ed|s)?|plunge[ds]?|crash(?:ed|es)?|declin(?:ed|ing|es)|lower|dovish|cut[s]?|eas(?:ed|ing)|contract(?:ed|ing)?|slow(?:ed|ing)?|miss(?:ed|es)?|weaker|weaken(?:ed|ing)?|paused?|decreas(?:ed|ing|es)|halted?|retreat(?:ed|ing)?)\b/i;

const OPINION_PATTERN =
  /\b(analysts?\s+(?:say|believe|expect|think)|strategists?\s+(?:say|warn|expect)|could|might|may\s+be|opinion|commentary|speculat|rumor)\b/i;

const POLICY_PATTERN =
  /\b(fomc|federal\s+reserve|sec\s+filing|8-k|10-q|10-k|ecb|bank\s+of\s+england|bls|treasury\s+announced|official\s+release|press\s+release|cme\s+group|export\s+restriction)\b/i;

const FLOW_PATTERN =
  /\b(inflow|outflow|open\s+interest|margin|liquidation|positioning|cot\s+report|holdings|tonnes|volume)\b/i;

const MECHANISM_PATTERN =
  /\b(yield|rate|dollar|liquidity|margin|capex|earnings|revenue|export|tariff|supply|demand|inflation|credit\s+spread|carry\s+trade|guidance|filing|etf\s+flow)\b/i;

const NUMBER_PATTERN =
  /(?:[+-]?\$\d[\d,]*(?:\.\d+)?(?:\s?[bmkBMK]|(?:\s+(?:billion|million|trillion)))?|[+-]?\d+(?:\.\d+)?%|[+-]?\d+(?:\.\d+)?\s?(?:bps|basis\s+points?))/g;

/** 64-bit SimHash fingerprint for O(1) Hamming near-duplicate detection across large feeds. */
export function computeSimHash64(normalizedText: string): bigint {
  const tokens = normalizedText.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return BigInt(0);
  const weights = new Array<number>(64).fill(0);

  for (const token of tokens) {
    const digest = createHash("sha256").update(token).digest();
    const h = digest.readBigUInt64BE(0);
    for (let bit = 0; bit < 64; bit++) {
      const isSet = ((h >> BigInt(bit)) & BigInt(1)) === BigInt(1);
      weights[bit] += isSet ? 1 : -1;
    }
  }

  let fp = BigInt(0);
  for (let bit = 0; bit < 64; bit++) {
    if (weights[bit] > 0) fp |= BigInt(1) << BigInt(bit);
  }
  return fp;
}

export function simHashSimilarity(a: bigint, b: bigint): number {
  let xor = a ^ b;
  let dist = 0;
  while (xor > BigInt(0)) {
    dist += Number(xor & BigInt(1));
    xor >>= BigInt(1);
  }
  return Number((1 - dist / 64).toFixed(4));
}

function splitClauses(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\s+[—–-]\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
}

function detectSubject(text: string): string {
  for (const rule of SUBJECT_RULES) {
    if (rule.pattern.test(text)) return rule.subject;
  }
  return "general_market";
}

function detectDirection(text: string): ClaimDirection {
  const hasUp = UP_PATTERN.test(text);
  const hasDown = DOWN_PATTERN.test(text);
  if (hasUp && !hasDown) return "up";
  if (hasDown && !hasUp) return "down";
  if (/\b(unchanged|flat|steady|held\s+steady)\b/i.test(text)) return "flat";
  return "uncertain";
}

function detectClaimType(text: string, authority: AuditedLineage["authority"]): ClaimType {
  if (OPINION_PATTERN.test(text)) return "opinion_commentary";
  if (POLICY_PATTERN.test(text) || authority === "primary_official") {
    return "policy_or_filing";
  }
  if (FLOW_PATTERN.test(text)) return "flow_or_positioning";
  return "empirical_data";
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

/**
 * Pure domain service (zero I/O) implementing institutional noise filtering:
 * 1. Atomic verifiable claim extraction with numeric figures & opinion vs fact typing
 * 2. Cross-lineage contradiction detection
 * 3. Configurable 5-component scoring R = wE*E + wT*T + wM*M + wS*S + wN*N (never hardcoded)
 */
export class ClaimAnalyzerService {
  extractClaims(lineages: AuditedLineage[]): AtomicClaim[] {
    const claims: AtomicClaim[] = [];
    let counter = 0;

    for (const lineage of lineages) {
      const combined = `${lineage.title}. ${lineage.excerpt}`.trim();
      const clauses = splitClauses(combined).slice(0, 3);
      if (clauses.length === 0 && lineage.title) clauses.push(lineage.title);

      for (const statement of clauses) {
        const numbers = Array.from(new Set(statement.match(NUMBER_PATTERN) ?? []));
        claims.push({
          claimId: `clm_${++counter}`,
          lineageId: lineage.lineageId,
          sourceUrl: lineage.canonicalUrl,
          authority: lineage.authority,
          temporalRelation: lineage.temporalRelation,
          subject: detectSubject(statement),
          direction: detectDirection(statement),
          claimType: detectClaimType(statement, lineage.authority),
          statement: statement.slice(0, 240),
          extractedNumbers: numbers,
        });
      }
    }

    return claims;
  }

  detectConflicts(claims: AtomicClaim[]): EvidenceConflict[] {
    const bySubject = new Map<string, AtomicClaim[]>();
    for (const claim of claims) {
      if (claim.direction !== "up" && claim.direction !== "down") continue;
      if (claim.subject === "general_market") continue;
      const list = bySubject.get(claim.subject) ?? [];
      list.push(claim);
      bySubject.set(claim.subject, list);
    }

    const conflicts: EvidenceConflict[] = [];
    let idx = 0;

    for (const [subject, list] of bySubject.entries()) {
      const upClaims = list.filter((c) => c.direction === "up");
      const downClaims = list.filter((c) => c.direction === "down");
      if (upClaims.length === 0 || downClaims.length === 0) continue;

      const distinctLineages = new Set([
        ...upClaims.map((c) => c.lineageId),
        ...downClaims.map((c) => c.lineageId),
      ]);
      if (distinctLineages.size < 2) continue;

      conflicts.push({
        conflictId: `cnf_${++idx}`,
        subject,
        upClaims: upClaims.slice(0, 3).map((c) => ({
          claimId: c.claimId,
          lineageId: c.lineageId,
          authority: c.authority,
          statement: c.statement,
        })),
        downClaims: downClaims.slice(0, 3).map((c) => ({
          claimId: c.claimId,
          lineageId: c.lineageId,
          authority: c.authority,
          statement: c.statement,
        })),
        resolutionGuidance: `Conflicting claims on '${subject}' across independent lineages — verify mathematically against primary market/FRED time series using run_quant_analysis before accepting either narrative.`,
      });
    }

    return conflicts;
  }

  /**
   * Cross-checks quantitative numbers inside extracted secondary/news claims against
   * live primary ground truth (SEC XBRL, FRED, Yahoo/Binance) so two outlets repeating
   * an inaccurate figure are explicitly flagged rather than blindly trusted.
   */
  verifyClaimsAgainstPrimaryData(
    claims: AtomicClaim[],
    primaryFacts: Array<{
      subject: string;
      metricLabel: string;
      value: number;
      unit: "percent" | "bps" | "currency";
      source: string;
    }>
  ): Array<{
    claimId: string;
    statement: string;
    status: "confirmed_by_primary_data" | "contradicts_primary_data" | "unverified_claim";
    matchedPrimarySource?: string;
    note: string;
  }> {
    const parseClaimNumbers = (rawTokens: string[]) =>
      rawTokens
        .map((tok) => {
          const clean = tok.trim();
          if (clean.endsWith("%")) {
            return { raw: clean, value: Number(clean.slice(0, -1)), unit: "percent" as const };
          }
          if (/bps|basis\s+points?/i.test(clean)) {
            return {
              raw: clean,
              value: Number(clean.replace(/[^0-9.+-]/g, "")),
              unit: "bps" as const,
            };
          }
          if (clean.includes("$")) {
            const mult = /trillion|t$/i.test(clean)
              ? 1e12
              : /billion|b$/i.test(clean)
                ? 1e9
                : /million|m$/i.test(clean)
                  ? 1e6
                  : /k$/i.test(clean)
                    ? 1e3
                    : 1;
            const num = Number(clean.replace(/[^0-9.+-]/g, ""));
            return { raw: clean, value: num * mult, unit: "currency" as const };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null && Number.isFinite(x.value));

    return claims.map((claim) => {
      const nums = parseClaimNumbers(claim.extractedNumbers);
      if (nums.length === 0) {
        return {
          claimId: claim.claimId,
          statement: claim.statement,
          status: "unverified_claim" as const,
          note: "Qualitative claim with no numeric figure to verify against primary time series.",
        };
      }

      const relevantFacts = primaryFacts.filter(
        (f) => f.subject === claim.subject || claim.statement.toLowerCase().includes(f.metricLabel.toLowerCase())
      );
      if (relevantFacts.length === 0) {
        return {
          claimId: claim.claimId,
          statement: claim.statement,
          status: "unverified_claim" as const,
          note: "No matching primary SEC/FRED/market measurement supplied for this subject.",
        };
      }

      for (const num of nums) {
        const sameUnitFacts = relevantFacts.filter((f) => f.unit === num.unit);
        if (sameUnitFacts.length === 0) continue;
        const confirmed = sameUnitFacts.find((f) => {
          const tol = Math.max(0.25, Math.abs(f.value) * 0.05);
          return Math.abs(Math.abs(num.value) - Math.abs(f.value)) <= tol;
        });
        if (confirmed) {
          return {
            claimId: claim.claimId,
            statement: claim.statement,
            status: "confirmed_by_primary_data" as const,
            matchedPrimarySource: confirmed.source,
            note: `Claim figure ${num.raw} aligns with primary ${confirmed.source} (${confirmed.metricLabel}: ${confirmed.value}).`,
          };
        }
        const closest = sameUnitFacts[0];
        return {
          claimId: claim.claimId,
          statement: claim.statement,
          status: "contradicts_primary_data" as const,
          matchedPrimarySource: closest.source,
          note: `DISCREPANCY: Secondary claim states ${num.raw}, whereas primary ${closest.source} reports ${closest.metricLabel} = ${closest.value}. Trust primary data.`,
        };
      }

      return {
        claimId: claim.claimId,
        statement: claim.statement,
        status: "unverified_claim" as const,
        note: "Units did not match available primary measurements.",
      };
    });
  }

  /**
   * Computes normalized 5-factor score R = wE*E + wT*T + wM*M + wS*S + wN*N.
   * Weights are dynamically configurable (and auto-normalized to sum to 1.0).
   */
  scoreLineage(
    lineage: AuditedLineage,
    query = "",
    customWeights?: Partial<RelevanceWeights>
  ): LineageScore {
    const merged: RelevanceWeights = {
      ...DEFAULT_RELEVANCE_WEIGHTS,
      ...customWeights,
    };
    const wSum =
      merged.entity + merged.time + merged.mechanism + merged.source + merged.novelty || 1;

    const hay = `${lineage.title} ${lineage.excerpt}`.toLowerCase();
    const tokens = tokenize(query);

    // E: Entity / query relevance [0..1]
    const E =
      tokens.length > 0
        ? Math.min(1, tokens.filter((t) => hay.includes(t)).length / Math.max(1, tokens.length))
        : 0.5;

    // T: Time / temporal causality [0..1]
    const T =
      lineage.temporalRelation === "pre_move_catalyst"
        ? 1.0
        : lineage.temporalRelation === "concurrent_window"
          ? 0.88
          : lineage.temporalRelation === "undated"
            ? 0.65
            : 0.35; // post-hoc commentary penalized

    // M: Economic mechanism presence [0..1]
    const isOpinion = OPINION_PATTERN.test(hay);
    const M = MECHANISM_PATTERN.test(hay) ? (isOpinion ? 0.6 : 0.95) : isOpinion ? 0.25 : 0.5;

    // S: Source authority quality [0..1]
    const S =
      lineage.authority === "primary_official"
        ? 1.0
        : lineage.authority === "reputable_secondary"
          ? 0.72
          : 0.15;

    // N: Information novelty (original source with low syndication echo scores highest) [0..1]
    const N = Number(Math.max(0.3, 1 / (1 + lineage.syndicatedCopyCount * 0.25)).toFixed(3));

    const reliabilityScore = Math.min(100, Math.round((0.55 * S + 0.3 * T + 0.15 * M) * 100));
    const relevanceScore = Math.min(100, Math.round((0.6 * E + 0.25 * M + 0.15 * N) * 100));
    const composite01 =
      (merged.entity * E +
        merged.time * T +
        merged.mechanism * M +
        merged.source * S +
        merged.novelty * N) /
      wSum;

    return {
      reliabilityScore,
      relevanceScore,
      compositeScore: Math.min(100, Math.round(composite01 * 100)),
    };
  }
}
