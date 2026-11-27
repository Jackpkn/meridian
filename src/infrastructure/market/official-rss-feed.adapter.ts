import { XMLParser } from "fast-xml-parser";
import type { RawFeedArticle } from "@/core/domain/market";
import type { PrimaryFeedPort } from "@/core/ports/market";
import { PiiSafetyGuardService } from "@/core/services/pii-safety-guard.service";

const FEED_TIMEOUT_MS = 6_000;

function withTimeout(ms: number, outer?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(ms);
  return outer ? AbortSignal.any([outer, timeoutSignal]) : timeoutSignal;
}

interface FeedSource {
  name: string;
  url: string;
}

const OFFICIAL_RSS_FEEDS: FeedSource[] = [
  {
    name: "Federal Reserve Press Releases",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
  },
  {
    name: "European Central Bank Press",
    url: "https://www.ecb.europa.eu/rss/press.html",
  },
  {
    name: "Bank of England News",
    url: "https://www.bankofengland.co.uk/rss/news",
  },
  {
    name: "Bureau of Labor Statistics Releases",
    url: "https://www.bls.gov/feed/bls_latest.rss",
  },
  {
    name: "SEC Press Releases",
    url: "https://www.sec.gov/news/pressreleases.rss",
  },
];

const GDELT_WIRE_DOMAINS = [
  "reuters.com",
  "ft.com",
  "bloomberg.com",
  "wsj.com",
  "apnews.com",
];

const ALLOWLIST_SEARCH_DOMAINS = [
  "federalreserve.gov",
  "sec.gov",
  "bls.gov",
  "treasury.gov",
  "ecb.europa.eu",
  "cmegroup.com",
  "gold.org",
  "cftc.gov",
  "reuters.com",
  "ft.com",
  "bloomberg.com",
  "wsj.com",
];

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function stripHtml(raw: unknown): string {
  return decodeHtmlEntities(String(raw ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function extractLink(item: Record<string, unknown>): string {
  const link = item.link;
  if (typeof link === "string") return link.trim();
  if (link && typeof link === "object") {
    const obj = link as Record<string, unknown>;
    if (typeof obj["@_href"] === "string") return obj["@_href"].trim();
  }
  if (typeof item.guid === "string") return item.guid.trim();
  return "";
}

function tokenizeQuery(query: string): string[] {
  const stop = new Set(["the", "and", "why", "did", "for", "with", "from", "fall", "drop", "rise"]);
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

/**
 * Fetches live official central-bank/agency RSS feeds via `fast-xml-parser`
 * plus optional domain-locked Tavily search (when TAVILY_API_KEY is set).
 */
export class OfficialRssFeedAdapter implements PrimaryFeedPort {
  readonly providerName = "Official Primary RSS Feeds (+ Domain-Locked Wire Search)";
  private readonly parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
  });
  private readonly safetyGuard = new PiiSafetyGuardService();

  constructor(
    private readonly options?: {
      secUserAgent?: string;
      tavilyApiKey?: string;
    }
  ) {}

  async fetchPrimaryArticles(params: {
    query: string;
    lookbackDays: number;
    maxItems?: number;
    signal?: AbortSignal;
  }): Promise<{
    sourcesQueried: string[];
    articles: RawFeedArticle[];
    warnings: string[];
  }> {
    const cutoffMs = Date.now() - Math.max(1, params.lookbackDays) * 24 * 3600 * 1000;
    const keywords = tokenizeQuery(params.query);
    const sourcesQueried: string[] = [];
    const warnings: string[] = [];
    const articles: RawFeedArticle[] = [];

    const rssResults = await Promise.allSettled(
      OFFICIAL_RSS_FEEDS.map(async (feed) => {
        sourcesQueried.push(feed.name);
        try {
          const res = await fetch(feed.url, {
            signal: withTimeout(FEED_TIMEOUT_MS, params.signal),
            cache: "no-store",
            headers: {
              "User-Agent":
                this.options?.secUserAgent ||
                "MeridianIntelligence research@meridian.ai",
              Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
            },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const xml = await res.text();
          return { feed, items: this.parseFeedXml(xml, feed.name) };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Feed fetch failed";
          throw new Error(`${feed.name}: ${msg}`);
        }
      })
    );

    for (const r of rssResults) {
      if (r.status === "rejected") {
        warnings.push(
          r.reason instanceof Error ? r.reason.message : "Feed fetch failed"
        );
        continue;
      }
      for (const art of r.value.items) {
        if (art.publishedAt) {
          const ts = Date.parse(art.publishedAt);
          if (!Number.isNaN(ts) && ts < cutoffMs) continue;
        }
        articles.push(art);
      }
    }

    // Free GDELT 2.0 domain-locked wire search (Reuters/FT/Bloomberg/WSJ/AP only)
    // with automatic Google News domain-scoped wire RSS fallback when GDELT rate-limits (HTTP 429).
    sourcesQueried.push("GDELT Domain-Locked Wires (Reuters/FT/Bloomberg/WSJ/AP)");
    let wireCount = 0;
    try {
      const gdeltItems = await this.fetchGdeltDomainLocked(
        params.query,
        params.lookbackDays,
        params.signal
      );
      wireCount += gdeltItems.length;
      articles.push(...gdeltItems);
    } catch (err) {
      warnings.push(
        err instanceof Error ? `GDELT: ${err.message}` : "GDELT wire search failed"
      );
    }

    if (wireCount === 0) {
      sourcesQueried.push("Google News Domain-Scoped Wire RSS (Reuters/FT/Bloomberg/WSJ)");
      try {
        const gnewsItems = await this.fetchGoogleNewsDomainLocked(
          params.query,
          cutoffMs,
          params.signal
        );
        articles.push(...gnewsItems);
      } catch (err) {
        warnings.push(
          err instanceof Error
            ? `Google News Wire RSS: ${err.message}`
            : "Google News wire fallback failed"
        );
      }
    }

    if (this.options?.tavilyApiKey) {
      sourcesQueried.push("Tavily Domain-Locked Primary/Wire Search");
      try {
        const searchItems = await this.fetchTavilyDomainLocked(
          params.query,
          params.lookbackDays,
          this.options.tavilyApiKey,
          params.signal
        );
        articles.push(...searchItems);
      } catch (err) {
        warnings.push(
          err instanceof Error ? err.message : "Domain-locked search failed"
        );
      }
    }

    // Score relevance while always preserving official policy releases within the window
    const scored = articles.map((a) => {
      const hay = `${a.title} ${a.text}`.toLowerCase();
      const hits = keywords.filter((kw) => hay.includes(kw)).length;
      const macroHit =
        /\b(rate|yield|inflation|cpi|fomc|treasury|dollar|gold|bullion|margin|etf|payroll|employment)\b/.test(
          hay
        )
          ? 1
          : 0;
      return { article: a, score: hits * 3 + macroHit };
    });

    scored.sort((a, b) => b.score - a.score);
    const maxItems = params.maxItems ?? 25;

    return {
      sourcesQueried,
      articles: scored.slice(0, maxItems).map((s) => s.article),
      warnings,
    };
  }

  private parseFeedXml(xml: string, sourceName: string): RawFeedArticle[] {
    const doc = this.parser.parse(xml) as Record<string, unknown>;
    const rssChannel = (doc.rss as Record<string, unknown> | undefined)
      ?.channel as Record<string, unknown> | undefined;
    const atomFeed = doc.feed as Record<string, unknown> | undefined;

    const rawItems = rssChannel
      ? asArray(rssChannel.item as Record<string, unknown> | Record<string, unknown>[])
      : atomFeed
        ? asArray(atomFeed.entry as Record<string, unknown> | Record<string, unknown>[])
        : [];

    const out: RawFeedArticle[] = [];
    for (const item of rawItems) {
      const url = extractLink(item);
      const rawTitle = stripHtml(item.title);
      if (!url || !rawTitle) continue;
      const rawText = stripHtml(
        item.description ?? item.summary ?? item.content ?? ""
      );
      // OWASP ASI01 / LLM01 defense: neutralize indirect prompt injections inside external RSS content
      const title = this.safetyGuard.sanitizeUntrustedContent(rawTitle).sanitizedText;
      const text = this.safetyGuard.sanitizeUntrustedContent(rawText).sanitizedText;
      const rawDate = item.pubDate ?? item.published ?? item.updated ?? item["dc:date"];
      const parsedMs = rawDate ? Date.parse(String(rawDate)) : NaN;
      out.push({
        url,
        title,
        text,
        publishedAt: Number.isNaN(parsedMs)
          ? undefined
          : new Date(parsedMs).toISOString(),
        sourceName,
      });
    }
    return out;
  }

  private async fetchGoogleNewsDomainLocked(
    query: string,
    cutoffMs: number,
    signal?: AbortSignal
  ): Promise<RawFeedArticle[]> {
    const terms = tokenizeQuery(query).slice(0, 4);
    if (terms.length === 0) return [];
    const domainScope = GDELT_WIRE_DOMAINS.map((d) => `site:${d}`).join(" OR ");
    const q = `(${terms.join(" OR ")}) (${domainScope})`;
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, {
      signal: withTimeout(FEED_TIMEOUT_MS, signal),
      cache: "no-store",
      headers: {
        "User-Agent":
          this.options?.secUserAgent ||
          "MeridianIntelligence research@meridian.ai",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const doc = this.parser.parse(xml) as Record<string, unknown>;
    const rssChannel = (doc.rss as Record<string, unknown> | undefined)
      ?.channel as Record<string, unknown> | undefined;
    const rawItems = rssChannel
      ? asArray(rssChannel.item as Record<string, unknown> | Record<string, unknown>[])
      : [];

    const out: RawFeedArticle[] = [];
    for (const item of rawItems.slice(0, 20)) {
      const rawTitle = stripHtml(item.title);
      if (!rawTitle) continue;
      // Extract true publisher domain from `<source url="https://www.reuters.com">` for authority scoring,
      // while preserving the REAL clickable item link so clicking the citation opens the live article (never 404).
      const sourceObj = item.source as Record<string, unknown> | undefined;
      const sourceUrl =
        sourceObj && typeof sourceObj["@_url"] === "string"
          ? sourceObj["@_url"].trim()
          : "";
      let publisherDomain: string | undefined;
      if (sourceUrl) {
        try {
          publisherDomain = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, "");
        } catch {
          publisherDomain = undefined;
        }
      }
      const itemLink = extractLink(item);
      if (!itemLink) continue;

      const rawDate = item.pubDate ?? item.published;
      const parsedMs = rawDate ? Date.parse(String(rawDate)) : NaN;
      if (!Number.isNaN(parsedMs) && parsedMs < cutoffMs) continue;

      const title = this.safetyGuard.sanitizeUntrustedContent(rawTitle).sanitizedText;
      const text = this.safetyGuard.sanitizeUntrustedContent(
        stripHtml(item.description ?? rawTitle)
      ).sanitizedText;

      out.push({
        url: itemLink,
        title,
        text,
        publishedAt: Number.isNaN(parsedMs)
          ? undefined
          : new Date(parsedMs).toISOString(),
        sourceName: "Google News Domain-Scoped Wire RSS",
        ...(publisherDomain ? { publisherDomain } : {}),
      });
    }
    return out;
  }

  private async fetchGdeltDomainLocked(
    query: string,
    lookbackDays: number,
    signal?: AbortSignal
  ): Promise<RawFeedArticle[]> {
    const terms = tokenizeQuery(query).slice(0, 5);
    if (terms.length === 0) return [];
    const domainFilter = GDELT_WIRE_DOMAINS.map((d) => `domain:${d}`).join(" OR ");
    const fullQuery = `(${terms.join(" OR ")}) (${domainFilter})`;
    const timespan = `${Math.min(30, Math.max(1, Math.round(lookbackDays)))}d`;
    const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(fullQuery)}&mode=ArtList&maxrecords=15&timespan=${timespan}&format=json`;
    const res = await fetch(url, {
      signal: withTimeout(FEED_TIMEOUT_MS, signal),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      articles?: Array<{
        url?: string;
        title?: string;
        seendate?: string;
        domain?: string;
      }>;
    };
    return (data.articles ?? [])
      .filter((a) => Boolean(a.url && a.title))
      .map((a) => {
        // GDELT seendate format: YYYYMMDDTHHMMSSZ
        const m = a.seendate?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
        const iso = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : undefined;
        return {
          url: String(a.url),
          title: String(a.title),
          text: `${a.title} (${a.domain || "wire"})`,
          publishedAt: iso,
          sourceName: "GDELT Wire Index",
        };
      });
  }

  private async fetchTavilyDomainLocked(
    query: string,
    lookbackDays: number,
    apiKey: string,
    signal?: AbortSignal
  ): Promise<RawFeedArticle[]> {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        topic: "finance",
        days: Math.min(30, Math.max(1, lookbackDays)),
        max_results: 12,
        include_domains: ALLOWLIST_SEARCH_DOMAINS,
      }),
    });
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{
        url?: string;
        title?: string;
        content?: string;
        published_date?: string;
      }>;
    };
    return (data.results ?? [])
      .filter((r) => Boolean(r.url && r.title))
      .map((r) => ({
        url: String(r.url),
        title: String(r.title),
        text: String(r.content ?? ""),
        publishedAt: r.published_date,
        sourceName: "Domain-Locked Wire Search",
      }));
  }
}
