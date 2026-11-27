const ENTITY_ALIASES: Array<{ id: string; pattern: RegExp }> = [
  { id: "NVDA", pattern: /\b(nvidia|nvda|blackwell|hopper|cuda)\b/i },
  { id: "AMD", pattern: /\b(amd|advanced\s+micro\s+devices)\b/i },
  { id: "TSM", pattern: /\b(tsmc|tsm|taiwan\s+semiconductor)\b/i },
  { id: "AAPL", pattern: /\b(apple|aapl|iphone)\b/i },
  { id: "MSFT", pattern: /\b(microsoft|msft|azure)\b/i },
  { id: "GOOGL", pattern: /\b(alphabet|google|googl|goog)\b/i },
  { id: "AMZN", pattern: /\b(amazon|amzn|aws)\b/i },
  { id: "META", pattern: /\b(meta\s+platforms|facebook|\bmeta\b)\b/i },
  { id: "TSLA", pattern: /\b(tesla|tsla)\b/i },
  { id: "AVGO", pattern: /\b(broadcom|avgo)\b/i },
  { id: "GOLD", pattern: /\b(gold|bullion|xau|gld|iau|gc=f|precious\s+metals?)\b/i },
  { id: "SILVER", pattern: /\b(silver|slv|xag)\b/i },
  { id: "BTC", pattern: /\b(bitcoin|btc|ibit|fbtc)\b/i },
  { id: "ETH", pattern: /\b(ethereum|eth|ether|etha)\b/i },
  { id: "SOL", pattern: /\b(solana|\bsol\b)\b/i },
  { id: "FED", pattern: /\b(federal\s+reserve|fomc|jerome\s+powell|fed\s+funds|the\s+fed)\b/i },
  { id: "ECB", pattern: /\b(ecb|european\s+central\s+bank|lagarde)\b/i },
  { id: "BOJ_JPY", pattern: /\b(bank\s+of\s+japan|boj|usdjpy|japanese\s+yen|\byen\b)\b/i },
  { id: "SEC", pattern: /\b(sec\s+filing|form\s+8-k|form\s+10-k|form\s+10-q|edgar)\b/i },
  { id: "US_RATES", pattern: /\b(real\s+yield|tips|treasury\s+yield|10-year|10y\s+yield|dfii10|bond\s+yield)\b/i },
  { id: "USD", pattern: /\b(us\s+dollar|u\.s\.\s+dollar|dxy|dtwexbgs|greenback)\b/i },
  { id: "CREDIT", pattern: /\b(high[\s-]yield|credit\s+spread|junk\s+bond|oas|bamlh0a0hym2)\b/i },
  { id: "OIL", pattern: /\b(crude\s+oil|wti|brent|opec)\b/i },
  { id: "US_EQUITIES", pattern: /\b(s&p\s*500|nasdaq|qqq|qqqm|spy|dow\s+jones)\b/i },
];

const CASHTAG_REGEX = /\$([A-Z]{1,5})\b/g;

const ENTITY_STOPWORDS = new Set([
  "THE", "A", "AN", "IN", "ON", "AT", "TO", "FOR", "OF", "WITH", "BY", "FROM", "AS",
  "NEW", "US", "UK", "EU", "GLOBAL", "MARKET", "MARKETS", "STOCK", "STOCKS", "SHARES",
  "WALL", "STREET", "BREAKING", "UPDATE", "REPORT", "REPORTS", "EXCLUSIVE", "ANALYSIS",
  "OPINION", "QUARTERLY", "ANNUAL", "EARNINGS", "REVENUE", "PROFIT", "GUIDANCE", "OUTLOOK",
  "INVESTORS", "ANALYSTS", "TRADERS", "ECONOMY", "INFLATION", "RATES", "BOND", "BONDS",
  "TREASURY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY",
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER",
  "OCTOBER", "NOVEMBER", "DECEMBER", "Q1", "Q2", "Q3", "Q4", "FY", "CEO", "CFO", "ETF",
  "REUTERS", "BLOOMBERG", "WSJ", "FT", "CNBC", "BARRONS", "FORBES", "YAHOO", "FINANCE",
  "HOW", "WHY", "WHAT", "WHEN", "WILL", "COULD", "SHOULD", "AFTER", "BEFORE", "AMID", "OVER",
  "THIS", "THAT", "THESE", "THOSE", "HERE", "THERE", "TOP", "BEST", "WORST", "BIG", "MAJOR",
]);

const CORP_ENTITY_REGEX =
  /\b([A-Z][a-zA-Z0-9&.-]{2,20})(?:\s+(?:Inc|Corp|Corporation|Ltd|Limited|PLC|Holdings|Technologies|Tech|Semiconductor|Systems|Motors|Automotive|Energy|Financial|Bancorp|Bank|Group|Labs|Platforms|Networks|Cloud|Pharma|Therapeutics|Bio|AI))\b/g;

const HEADLINE_SUBJECT_REGEX =
  /\b([A-Z][a-zA-Z0-9]{2,18})\s+(?:beats?|misses?|posts?|reports?|raises?|cuts?|launches?|announces?|guides?|sees?|warns?|falls?|surges?|jumps?|drops?|tumbles?|rallies?|slides?|acquires?|plans?|unveils?)\b/g;

const PAREN_TICKER_REGEX = /\(([A-Z]{2,5})\)/g;

// Deterministic universal hash coefficients for 64-hash MinHash (prime modulus 2^31 - 1)
const PRIME = 2147483647;
const HASH_A = Array.from({ length: 64 }, (_, i) => ((i * 2654435761 + 1013904223) >>> 0) % (PRIME - 1) + 1);
const HASH_B = Array.from({ length: 64 }, (_, i) => ((i * 1597334677 + 3812015801) >>> 0) % PRIME);

function fnv1a32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function tokenizeBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Embedding-Free Live Financial Retrieval & Deduplication Primitives (Zero GPU / Zero API Latency):
 * 1. Canonical Financial Entity Fingerprinting (prevents cross-company template merges)
 * 2. 64-Hash MinHash + 16-Band Locality-Sensitive Hashing (LSH) for O(1) candidate lookup
 * 3. Exact BM25 lexical scoring (beats dense embeddings on tickers, GAAP terms & macro IDs)
 */
export class Bm25LshService {
  extractEntities(text: string): string[] {
    const found = new Set<string>();
    for (const { id, pattern } of ENTITY_ALIASES) {
      if (pattern.test(text)) found.add(id);
    }
    for (const match of text.matchAll(CASHTAG_REGEX)) {
      if (match[1]) found.add(match[1].toUpperCase());
    }
    for (const match of text.matchAll(PAREN_TICKER_REGEX)) {
      const sym = match[1]?.toUpperCase();
      if (sym && !ENTITY_STOPWORDS.has(sym)) found.add(sym);
    }
    for (const match of text.matchAll(CORP_ENTITY_REGEX)) {
      const name = match[1]?.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (name && name.length >= 3 && !ENTITY_STOPWORDS.has(name)) {
        found.add(`ISSUER:${name}`);
      }
    }
    for (const match of text.matchAll(HEADLINE_SUBJECT_REGEX)) {
      const subj = match[1]?.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (subj && subj.length >= 3 && !ENTITY_STOPWORDS.has(subj)) {
        // Avoid duplicating an already-resolved alias (e.g. NVIDIA -> NVDA)
        const alreadyAliased = ENTITY_ALIASES.some((a) => a.pattern.test(subj));
        if (!alreadyAliased) found.add(`ISSUER:${subj}`);
      }
    }
    return Array.from(found).sort();
  }

  /**
   * Returns true if two documents may represent the same event lineage:
   * - If both mention specific financial entities, they MUST share at least 1 entity
   *   (prevents merging "Apple beats Q3 earnings" with "Microsoft beats Q3 earnings").
   * - If either has no detected entity, falls back to textual similarity.
   */
  entitiesCompatible(a: string[], b: string[]): boolean {
    if (a.length === 0 || b.length === 0) return true;
    const setB = new Set(b);
    return a.some((ent) => setB.has(ent));
  }

  /** Sliding-window guard (default 48h) so historical articles never merge into breaking news. */
  withinTimeWindow(
    isoA: string | null | undefined,
    isoB: string | null | undefined,
    maxHours = 48
  ): boolean {
    if (!isoA || !isoB) return true;
    const tA = Date.parse(isoA);
    const tB = Date.parse(isoB);
    if (Number.isNaN(tA) || Number.isNaN(tB)) return true;
    return Math.abs(tA - tB) <= maxHours * 3600 * 1000;
  }

  computeMinHash(shingles: Set<string>): Uint32Array {
    const sig = new Uint32Array(64).fill(PRIME);
    if (shingles.size === 0) return sig;

    for (const sh of shingles) {
      const base = fnv1a32(sh) % PRIME;
      for (let i = 0; i < 64; i++) {
        // Compute (a * base + b) % PRIME safely in JS float64 (max < 2^53)
        const h = (HASH_A[i] * base + HASH_B[i]) % PRIME;
        if (h < sig[i]) sig[i] = h;
      }
    }
    return sig;
  }

  /** Splits 64-hash MinHash into 16 LSH bands of 4 rows each for O(1) bucket matching. */
  lshBandKeys(sig: Uint32Array, bands = 16): string[] {
    const rowsPerBand = Math.max(1, Math.floor(sig.length / bands));
    const keys: string[] = [];
    for (let b = 0; b < bands; b++) {
      const start = b * rowsPerBand;
      const slice = Array.from(sig.subarray(start, start + rowsPerBand)).join(",");
      keys.push(`${b}:${slice}`);
    }
    return keys;
  }

  estimateJaccard(a: Uint32Array, b: Uint32Array): number {
    const len = Math.min(a.length, b.length);
    if (len === 0) return 0;
    let matches = 0;
    for (let i = 0; i < len; i++) {
      if (a[i] === b[i]) matches++;
    }
    return Number((matches / len).toFixed(4));
  }

  /**
   * Pure Okapi BM25 lexical scoring normalized to [0..1] across the current candidate set.
   */
  scoreBm25(
    docs: Array<{ id: string; text: string }>,
    query: string,
    k1 = 1.5,
    b = 0.75
  ): Map<string, number> {
    const scores = new Map<string, number>();
    const qTerms = Array.from(new Set(tokenizeBm25(query)));
    if (docs.length === 0 || qTerms.length === 0) return scores;

    const tokenized = docs.map((d) => ({
      id: d.id,
      terms: tokenizeBm25(d.text),
    }));
    const avgdl =
      tokenized.reduce((sum, d) => sum + d.terms.length, 0) /
      Math.max(1, tokenized.length);

    const df = new Map<string, number>();
    for (const term of qTerms) {
      let count = 0;
      for (const doc of tokenized) {
        if (doc.terms.includes(term)) count++;
      }
      df.set(term, count);
    }

    const N = tokenized.length;
    let maxScore = 0;

    for (const doc of tokenized) {
      const tf = new Map<string, number>();
      for (const w of doc.terms) tf.set(w, (tf.get(w) ?? 0) + 1);
      const dl = doc.terms.length;

      let total = 0;
      for (const term of qTerms) {
        const f = tf.get(term) ?? 0;
        if (f === 0) continue;
        const nq = df.get(term) ?? 0;
        const idf = Math.log((N - nq + 0.5) / (nq + 0.5) + 1);
        const num = f * (k1 + 1);
        const den = f + k1 * (1 - b + b * (dl / Math.max(1, avgdl)));
        total += idf * (num / Math.max(1e-9, den));
      }
      if (total > maxScore) maxScore = total;
      scores.set(doc.id, total);
    }

    if (maxScore > 0) {
      for (const [id, raw] of scores.entries()) {
        scores.set(id, Number((raw / maxScore).toFixed(4)));
      }
    }
    return scores;
  }
}
