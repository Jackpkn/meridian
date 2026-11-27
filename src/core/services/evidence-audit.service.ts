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
import { Bm25LshService } from "./bm25-lsh.service";
import {
  ClaimAnalyzerService,
  computeSimHash64,
  simHashSimilarity,
  type RelevanceWeights,
} from "./claim-analyzer.service";

const PRIMARY_DOMAINS = [
  // US & Global Central Banks / Regulators / Statistics
  "federalreserve.gov",
  "sec.gov",
  "fred.stlouisfed.org",
  "bls.gov",
  "bea.gov",
  "treasury.gov",
  "ecb.europa.eu",
  "bankofengland.co.uk",
  "boj.or.jp",
  "rbi.org.in",
  "sebi.gov.in",
  "esma.europa.eu",
  "bis.org",
  "imf.org",
  // Official Exchanges, Clearing & Commodity Authorities
  "cmegroup.com",
  "gold.org",
  "lbma.org.uk",
  "cftc.gov",
  "opec.org",
  "eia.gov",
  "nseindia.com",
  "bseindia.com",
];

const REPUTABLE_SECONDARY_DOMAINS = [
  // Global Institutional Financial Wires
  "reuters.com",
  "bloomberg.com",
  "ft.com",
  "wsj.com",
  "apnews.com",
  "nikkei.com",
  // Rating Agencies, Asset-Class & Specialist Reviewed Research / IR
  "spglobal.com",
  "moodys.com",
  "fitchratings.com",
  "morningstar.com",
  "coinmetrics.io",
  "glassnode.com",
  "ethereum.org",
  "bitcoin.org",
  "semianalysis.com",
  "nvidianews.nvidia.com",
  "investor.tsmc.com",
  "economictimes.indiatimes.com",
  "livemint.com",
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
  constructor(
    private readonly claimAnalyzer = new ClaimAnalyzerService(),
    private readonly bm25Lsh = new Bm25LshService()
  ) {}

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

  classifyAuthority(
    urlStr: string,
    customReviewedDomains?: { primary?: string[]; secondary?: string[] },
    publisherDomain?: string
  ): SourceAuthority {
    try {
      const parsedHost = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      const host = publisherDomain?.trim()
        ? publisherDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]
        : parsedHost;
      const primaryList = customReviewedDomains?.primary
        ? [...PRIMARY_DOMAINS, ...customReviewedDomains.primary]
        : PRIMARY_DOMAINS;
      const secondaryList = customReviewedDomains?.secondary
        ? [...REPUTABLE_SECONDARY_DOMAINS, ...customReviewedDomains.secondary]
        : REPUTABLE_SECONDARY_DOMAINS;
      if (primaryList.some((d) => host === d || host.endsWith(`.${d}`))) {
        return "primary_official";
      }
      if (secondaryList.some((d) => host === d || host.endsWith(`.${d}`))) {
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
    customReviewedDomains?: { primary?: string[]; secondary?: string[] };
    corroboratedEntities?: string[];
  }): PrimaryEvidenceReport & {
    claims: AtomicClaim[];
    conflicts: EvidenceConflict[];
  } {
    const dropNoise = params.dropUnverifiedNoise ?? false;
    const corroboratedSet = new Set(
      (params.corroboratedEntities ?? []).map((e) => e.toUpperCase())
    );
    const seenHashes = new Map<string, string>();
    const seenCanonicalUrls = new Map<string, string>();
    const clusters: Array<
      AuditedLineage & {
        shingles: Set<string>;
        simHash: bigint;
        minHash: Uint32Array;
        entityIds: string[];
      }
    > = [];
    const lshBuckets = new Map<string, Set<number>>();
    const rejected: RejectedSource[] = [];
    let noiseRejected = 0;

    // Sort primary_official first so primary sources become the origin lineage when syndicated
    const rank = (a: SourceAuthority) =>
      a === "primary_official" ? 0 : a === "reputable_secondary" ? 1 : 2;

    const sorted = [...params.items].sort(
      (a, b) =>
        rank(
          this.classifyAuthority(a.url, params.customReviewedDomains, a.publisherDomain)
        ) -
        rank(
          this.classifyAuthority(b.url, params.customReviewedDomains, b.publisherDomain)
        )
    );

    for (const item of sorted) {
      const canonicalUrl = this.canonicalizeUrl(item.url || "");
      const authority = this.classifyAuthority(
        canonicalUrl,
        params.customReviewedDomains,
        item.publisherDomain
      );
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
      const minHash = this.bm25Lsh.computeMinHash(shingles);
      const bandKeys = this.bm25Lsh.lshBandKeys(minHash);
      const entityIds = this.bm25Lsh.extractEntities(`${title} ${text}`);

      // O(1) LSH candidate lookup + fallback scan on small feeds, strictly gated by
      // Financial Entity Fingerprint compatibility and 48-hour sliding time window
      const candidateIndices = new Set<number>();
      for (const bk of bandKeys) {
        const bucket = lshBuckets.get(bk);
        if (bucket) {
          for (const idx of bucket) candidateIndices.add(idx);
        }
      }
      if (clusters.length <= 64) {
        for (let i = 0; i < clusters.length; i++) candidateIndices.add(i);
      }

      let nearMatch: (typeof clusters)[number] | undefined;
      for (const idx of candidateIndices) {
        const c = clusters[idx];
        if (!this.bm25Lsh.entitiesCompatible(c.entityIds, entityIds)) continue;
        if (!this.bm25Lsh.withinTimeWindow(c.publishedAt, item.publishedAt, 48)) {
          continue;
        }
        const isNearDup =
          simHashSimilarity(c.simHash, simHash) >= 0.92 ||
          this.bm25Lsh.estimateJaccard(c.minHash, minHash) >= 0.55 ||
          jaccard(c.shingles, shingles) >= 0.55;
        if (isNearDup) {
          nearMatch = c;
          break;
        }
      }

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
      const temporalRelation = this.classifyTemporalRelation(
        item.publishedAt,
        params.moveStartIso,
        params.moveEndIso
      );
      const isQuantCorroborated =
        corroboratedSet.size > 0 &&
        entityIds.some((e) => corroboratedSet.has(e.replace(/^ISSUER:/, "")));
      const causalityStatus: AuditedLineage["causalityStatus"] =
        temporalRelation === "post_hoc_commentary"
          ? "post_hoc_commentary"
          : temporalRelation === "pre_move_catalyst"
            ? isQuantCorroborated
              ? "corroborated_driver"
              : "pre_move_candidate"
            : isQuantCorroborated
              ? "corroborated_driver"
              : "concurrent_unverified";

      const baseLineage: AuditedLineage = {
        lineageId,
        canonicalUrl,
        title,
        excerpt: text.slice(0, 260),
        publishedAt: item.publishedAt ?? null,
        authority,
        temporalRelation,
        causalityStatus,
        syndicatedCopyCount: 0,
        syndicatedUrls: [],
        reliabilityScore: 0,
        relevanceScore: 0,
        compositeScore: 0,
        entityIds,
      };
      const scores = this.claimAnalyzer.scoreLineage(
        baseLineage,
        params.query,
        params.relevanceWeights
      );
      const newClusterIdx = clusters.length;
      clusters.push({
        ...baseLineage,
        ...scores,
        shingles,
        simHash,
        minHash,
        entityIds,
      });
      for (const bk of bandKeys) {
        let bucket = lshBuckets.get(bk);
        if (!bucket) {
          bucket = new Set<number>();
          lshBuckets.set(bk, bucket);
        }
        bucket.add(newClusterIdx);
      }
    }

    // Apply exact BM25 lexical scoring across surviving lineages when a query is present
    const bm25Scores = params.query
      ? this.bm25Lsh.scoreBm25(
          clusters.map((c) => ({ id: c.lineageId, text: `${c.title} ${c.excerpt}` })),
          params.query
        )
      : new Map<string, number>();

    const rankedLineages: AuditedLineage[] = clusters
      .map((c) => {
        const bm25 = bm25Scores.get(c.lineageId);
        const blendedRelevance =
          bm25 !== undefined
            ? Math.min(100, Math.round(0.65 * c.relevanceScore + 0.35 * bm25 * 100))
            : c.relevanceScore;
        const blendedComposite =
          bm25 !== undefined
            ? Math.min(100, Math.round(0.85 * c.compositeScore + 0.15 * bm25 * 100))
            : c.compositeScore;
        return {
          lineageId: c.lineageId,
          canonicalUrl: c.canonicalUrl,
          title: c.title,
          excerpt: c.excerpt,
          publishedAt: c.publishedAt,
          authority: c.authority,
          temporalRelation: c.temporalRelation,
          causalityStatus: c.causalityStatus,
          syndicatedCopyCount: c.syndicatedCopyCount,
          syndicatedUrls: c.syndicatedUrls,
          reliabilityScore: c.reliabilityScore,
          relevanceScore: blendedRelevance,
          compositeScore: blendedComposite,
          entityIds: c.entityIds,
          ...(bm25 !== undefined ? { bm25Score: bm25 } : {}),
        };
      })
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
