import { createHash } from "node:crypto";
import type { AtomicClaim, EvidenceConflict } from "../domain/evidence";
import type {
  AuditedLineage,
  PrimaryEvidenceReport,
  RawFeedArticle,
  RejectedSource,
  SourceAuthority,
  TemporalRelation,
} from "../domain/market";
import {
  ClaimAnalyzerService,
  computeSimHash64,
  simHashSimilarity,
  type RelevanceWeights,
} from "./claim-analyzer.service";

const PRIMARY_DOMAINS = [
  "federalreserve.gov",
  "sec.gov",
  "fred.stlouisfed.org",
  "bls.gov",
  "bea.gov",
  "treasury.gov",
  "ecb.europa.eu",
  "cmegroup.com",
  "gold.org",
  "cftc.gov",
  "bis.org",
  "imf.org",
];

const REPUTABLE_SECONDARY_DOMAINS = [
  "reuters.com",
  "bloomberg.com",
  "ft.com",
  "wsj.com",
  "apnews.com",
];

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "ref",
  "source",
  "cmpid",
]);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toShingles(norm: string): Set<string> {
  const words = norm.split(" ").filter(Boolean);
  const set = new Set<string>();
  for (let i = 0; i <= Math.max(0, words.length - 3); i++) {
    set.add(words.slice(i, i + 3).join(" "));
  }
  return set;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Pure domain service for Financial Intelligence Noise Control:
 * 1. Canonical URL normalization
 * 2. Primary official vs reputable secondary vs unverified noise classification
 * 3. Exact SHA-256 + Jaccard shingle syndication clustering (N copies -> 1 lineage)
 * 4. Temporal causality guard flagging post-move commentary vs pre-move catalysts
 */
export class EvidenceAuditService {
  constructor(private readonly claimAnalyzer = new ClaimAnalyzerService()) {}

  canonicalizeUrl(rawUrl: string): string {
    try {
      const u = new URL(rawUrl.trim());
      u.hash = "";
      u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
      for (const key of Array.from(u.searchParams.keys())) {
        if (TRACKING_PARAMS.has(key.toLowerCase())) {
          u.searchParams.delete(key);
        }
      }
      u.pathname = u.pathname.replace(/\/amp\/?$/i, "").replace(/\/+$/, "") || "/";
      return u.toString();
    } catch {
      return rawUrl.trim();
    }
  }

  classifyAuthority(urlStr: string): SourceAuthority {
    try {
      const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      if (PRIMARY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
        return "primary_official";
      }
      if (
        REPUTABLE_SECONDARY_DOMAINS.some(
          (d) => host === d || host.endsWith(`.${d}`)
        )
      ) {
        return "reputable_secondary";
      }
      return "unverified_noise";
    } catch {
      return "unverified_noise";
    }
  }

  classifyTemporalRelation(
    publishedAt: string | undefined,
    moveStartIso?: string,
    moveEndIso?: string
  ): TemporalRelation {
    if (!publishedAt || !moveStartIso) return "undated";
    const pubMs = Date.parse(publishedAt);
    const startMs = Date.parse(moveStartIso);
    const endMs = moveEndIso ? Date.parse(moveEndIso) : startMs + 24 * 3600 * 1000;
    if (Number.isNaN(pubMs) || Number.isNaN(startMs)) return "undated";

    if (pubMs <= startMs) return "pre_move_catalyst";
    if (!Number.isNaN(endMs) && pubMs <= endMs) return "concurrent_window";
    return "post_hoc_commentary";
  }

  audit(params: {
    items: RawFeedArticle[];
    query?: string;
    moveStartIso?: string;
    moveEndIso?: string;
    dropUnverifiedNoise?: boolean;
    relevanceWeights?: Partial<RelevanceWeights>;
  }): PrimaryEvidenceReport & {
    claims: AtomicClaim[];
    conflicts: EvidenceConflict[];
  } {
    const dropNoise = params.dropUnverifiedNoise ?? false;
    const seenHashes = new Map<string, string>();
    const seenCanonicalUrls = new Map<string, string>();
    const clusters: Array<
      AuditedLineage & { shingles: Set<string>; simHash: bigint }
    > = [];
    const rejected: RejectedSource[] = [];
    let noiseRejected = 0;

    // Sort primary_official first so primary sources become the origin lineage when syndicated
    const rank = (a: SourceAuthority) =>
      a === "primary_official" ? 0 : a === "reputable_secondary" ? 1 : 2;

    const sorted = [...params.items].sort(
      (a, b) => rank(this.classifyAuthority(a.url)) - rank(this.classifyAuthority(b.url))
    );

    for (const item of sorted) {
      const canonicalUrl = this.canonicalizeUrl(item.url || "");
      const authority = this.classifyAuthority(canonicalUrl);
      const title = (item.title || "").trim() || "(Untitled)";
      const text = (item.text || "").trim();

      if (dropNoise && authority === "unverified_noise") {
        noiseRejected++;
        rejected.push({
          url: canonicalUrl,
          title,
          reason: "unverified_noise_domain",
        });
        continue;
      }

      if (seenCanonicalUrls.has(canonicalUrl)) {
        const lineageId = seenCanonicalUrls.get(canonicalUrl)!;
        rejected.push({
          url: canonicalUrl,
          title,
          reason: "exact_text_duplicate",
          lineageId,
        });
        continue;
      }

      const norm = normalizeText(`${title} ${text}`);
      const hash = createHash("sha256").update(norm).digest("hex");
      if (seenHashes.has(hash)) {
        const lineageId = seenHashes.get(hash)!;
        const cluster = clusters.find((c) => c.lineageId === lineageId);
        if (cluster) {
          cluster.syndicatedCopyCount++;
          cluster.syndicatedUrls.push(canonicalUrl);
        }
        rejected.push({
          url: canonicalUrl,
          title,
          reason: "exact_text_duplicate",
          lineageId,
        });
        continue;
      }

      const shingles = toShingles(norm);
      const simHash = computeSimHash64(norm);
      const nearMatch = clusters.find(
        (c) =>
          simHashSimilarity(c.simHash, simHash) >= 0.92 ||
          jaccard(c.shingles, shingles) >= 0.55
      );
      if (nearMatch) {
        nearMatch.syndicatedCopyCount++;
        nearMatch.syndicatedUrls.push(canonicalUrl);
        seenCanonicalUrls.set(canonicalUrl, nearMatch.lineageId);
        rejected.push({
          url: canonicalUrl,
          title,
          reason: "near_duplicate_syndication",
          lineageId: nearMatch.lineageId,
        });
        continue;
      }

      const lineageId = `lin_${clusters.length + 1}`;
      seenHashes.set(hash, lineageId);
      seenCanonicalUrls.set(canonicalUrl, lineageId);
      const baseLineage: AuditedLineage = {
        lineageId,
        canonicalUrl,
        title,
        excerpt: text.slice(0, 260),
        publishedAt: item.publishedAt ?? null,
        authority,
        temporalRelation: this.classifyTemporalRelation(
          item.publishedAt,
          params.moveStartIso,
          params.moveEndIso
        ),
        syndicatedCopyCount: 0,
        syndicatedUrls: [],
        reliabilityScore: 0,
        relevanceScore: 0,
        compositeScore: 0,
      };
      const scores = this.claimAnalyzer.scoreLineage(
        baseLineage,
        params.query,
        params.relevanceWeights
      );
      clusters.push({
        ...baseLineage,
        ...scores,
        shingles,
        simHash,
      });
    }

    const rankedLineages: AuditedLineage[] = clusters
      .map((c) => ({
        lineageId: c.lineageId,
        canonicalUrl: c.canonicalUrl,
        title: c.title,
        excerpt: c.excerpt,
        publishedAt: c.publishedAt,
        authority: c.authority,
        temporalRelation: c.temporalRelation,
        syndicatedCopyCount: c.syndicatedCopyCount,
        syndicatedUrls: c.syndicatedUrls,
        reliabilityScore: c.reliabilityScore,
        relevanceScore: c.relevanceScore,
        compositeScore: c.compositeScore,
      }))
      .sort((a, b) => b.compositeScore - a.compositeScore);

    const claims = this.claimAnalyzer.extractClaims(rankedLineages);
    const conflicts = this.claimAnalyzer.detectConflicts(claims);

    return {
      inputCount: params.items.length,
      keptLineageCount: rankedLineages.length,
      rejectedCount: rejected.length,
      syndicatedDuplicatesCollapsed: rejected.length - noiseRejected,
      noiseDomainsRejected: noiseRejected,
      lineages: rankedLineages,
      claims,
      conflicts,
      auditTrailRejected: rejected,
    };
  }
}
