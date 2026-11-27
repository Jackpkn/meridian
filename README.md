# Meridian — Institutional Financial Intelligence & AI Wealth Manager

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Cloud%20Run-1f6f54?style=flat-square)](https://meridian-1038292365002.asia-south1.run.app)
[![CI & 30 Agent Evals](https://github.com/Jackpkn/meridian/actions/workflows/ci.yml/badge.svg)](https://github.com/Jackpkn/meridian/actions/workflows/ci.yml)

**Live Demo:** https://meridian-1038292365002.asia-south1.run.app

**Meridian** is a standalone, SOLID-architected multi-investor AI wealth management and financial intelligence platform powered by **Google Gemini 4** (`@google/genai` on Vertex AI with `GEMINI_API_KEY` & optional Claude failover).

Unlike generic finance chatbots that summarize clickbait headlines or hallucinate portfolio numbers, Meridian enforces **mathematical proof over articles**, **6-stage deterministic noise removal**, **strict per-investor isolation**, **a 5-gate sequential recommendation & Layer 9 tax/cost engine**, **official Gemini API Human-in-the-Loop pause/resume**, and **post-generation numerical grounding + Devil's Advocate verification** on every response.

---

## Architecture at a Glance

```mermaid
flowchart TD
    Q["User Prompt / Proactive Monitor Trigger"] --> ISO["Investor Isolation & 3-Layer Context\n(profile.json, skills.md, goals.md, Living Memory)"]
    ISO --> AI["Gemini 4 Agentic Tool Loop\n(Thinking + Live Tools)"]

    AI --> MKT["Live Market & Primary Data\nYahoo · Binance · FRED · SEC EDGAR · Official RSS"]
    AI --> QUANT["Quantitative & Portfolio Engines\nRidge/OLS · Granger · Shrinkage Cov · VaR · ETF Look-Through"]
    AI --> DEC["5-Gate Decision + Layer 9 Tax Engine\nSuitability · Risk-Budget Sizing · STCG/LTCG · Wash-Sale"]
    AI --> NOISE["6-Stage Noise Removal Pipeline\nAuthority Filter · MinHash LSH · Entity Guard · BM25"]

    AI -->|"stage_portfolio_action"| HITL["Official Gemini HITL Pause\n(Checkpoint + thoughtSignature)"]
    HITL -->|"Approve & Paper-Execute"| LEDGER["Deterministic Paper Ledger\n(Updates profile.json + Rollback Snapshot)"]
    HITL -->|"Reject"| RESUME["Resume via functionResponse(id, name, decision)"]
    LEDGER --> RESUME

    AI --> VERIFY["Post-Generation Checks\nData Quality · Exact Numeric/URL Grounding · Devil's Advocate Critic"]
    RESUME --> VERIFY
    VERIFY --> SNAP["Immutable Point-in-Time Snapshot\n(JSONL + Optional PostgreSQL via Drizzle)"]
    SNAP --> UI["Final Response UI\nWork Trace · Advisory Brief · Inline SVG Visuals · Audit Receipt · IC Brief PDF"]
```

---

## 1. How Noise Removal & Primary-Source Filtering Works

Whenever Meridian researches news or catalysts (`fetch_primary_evidence`, `audit_evidence_sources`), every candidate item passes through **6 deterministic, embedding-free gates** (`EvidenceAuditService`, `Bm25LshService`, `ClaimAnalyzerService`):

1. **Primary-First Official Ingestion (`OfficialRssFeedAdapter`):**
   - Queries official institutional feeds first with 6-second per-feed timeouts: **Federal Reserve, ECB, Bank of England, Bureau of Labor Statistics (BLS), and SEC Press Releases**, plus GDELT reputable wires (Reuters, Bloomberg, Financial Times, WSJ, AP), automatic **Google News Domain-Scoped Wire RSS fallback** (extracting true publisher domains from `<source url>` when GDELT rate-limits), and optional allowlisted Tavily search. All external text passes through HTML entity decoding and **OWASP ASI01 indirect prompt-injection sanitization** before entering the model context.
2. **Canonical URL Normalization:**
   - Strips tracking noise (`utm_*`, `fbclid`, `gclid`, `ref`, `cmpid`), `/amp` suffixes, `www.`, and fragments so syndicated links collapse reliably.
3. **Global & Asset-Specific 3-Tier Authority Classification:**
   - **`primary_official`**: Global regulators, central banks, and exchanges (`federalreserve.gov`, `sec.gov`, `fred.stlouisfed.org`, `bls.gov`, `bea.gov`, `treasury.gov`, `rbi.org.in`, `sebi.gov.in`, `ecb.europa.eu`, `bankofengland.co.uk`, `boj.or.jp`, `esma.europa.eu`, `nseindia.com`, `bseindia.com`, `cmegroup.com`, `lbma.org.uk`, `gold.org`, `opec.org`, `eia.gov`, `cftc.gov`, `bis.org`, `imf.org`).
   - **`reputable_secondary`**: Institutional financial wires & asset-specific research tiers (`reuters.com`, `bloomberg.com`, `ft.com`, `wsj.com`, `apnews.com`, `coinmetrics.io`, `glassnode.com`, `semianalysis.com`, `morningstar.com`, `spglobal.com`, `moodys.com`, `fitchratings.com`) plus custom workspace-reviewed domains.
   - **`unverified_noise`**: Retail blogs, SEO clickbait aggregators, and unverified chatter. Dropped when `dropUnverifiedNoise` is active and **retained in `auditTrailRejected`** with explicit rejection reasons.
4. **Syndication Collapse ($N$ copies → 1 Event Lineage) with Proper-Noun Entity Guard:**
   - Uses **SHA-256 exact hashing**, **64-hash MinHash with 16-band LSH**, **64-bit SimHash**, and **3-word Jaccard shingles** to cluster wire reprints into a single lineage.
   - **Canonical + Proper-Noun Entity Fingerprinting (`Bm25LshService.entitiesCompatible`):** Extracts canonical tickers, macro entities, parenthetical tickers, and corporate/headline proper-noun issuers so even unlisted companies sharing identical earnings templates (e.g., *Palantir* vs. *Snowflake*) achieve a **0% false-merge rate**.
   - **48-Hour Sliding Window Guard (`withinTimeWindow`):** Prevents historical articles from collapsing into breaking news.
5. **Honest Causality Discipline (`classifyTemporalRelation` + `causalityStatus`):**
   - Pre-move articles are labeled **`pre_move_candidate`** (timing only—never claimed as proven cause) until quantitatively corroborated (`corroborated_driver`); concurrent and post-move pieces are labeled `concurrent_unverified` and `post_hoc_commentary`.
6. **Okapi BM25 Lexical Ranking + Primary-Data Claim Cross-Checking:**
   - Ranks exact financial terms via BM25, surfaces opposing directional claims in `conflicts[]`, and cross-verifies numeric claims inside secondary articles against primary SEC/FRED/Yahoo measurements (`verifyClaimsAgainstPrimaryData`, flagging `contradicts_primary_data`).

---

## 2. How the Core Analysis & Decision Engine Works

When you ask a question on an investor's thread, `WealthOrchestratorService` executes the following stages:

### A. Strict Per-Investor Isolation & 3-Layer Context
- Acquires a per-thread execution lock (`ThreadLockManager`).
- Loads **only** the active investor's structured `profile.json` (income, outflows, liabilities, holdings, share counts, cost basis, acquisition dates, ETF expense ratios, STCG/LTCG tax rates, constraints, exclusions, review trigger), narrative mandates (`investor_profile.md`, `skills.md`, `preferences.md`, `goals.md`), living memory, period log, session notes, and decision-loop track record.
- File reads (`FsMemoryStore.readWorkspaceFile`) are path-locked strictly to that investor's own directories.

### B. Dynamic Live Tool Execution (Gemini 4)
Gemini 4 streams transparent reasoning (`thinking.delta`) and dynamically invokes whichever live tools fit the question:

| Category | Tools | Data & Math Engine |
|---|---|---|
| **Live Market & Macro** | `fetch_market_price_window`, `fetch_macro_drivers`, `fetch_crypto_derivatives` | Split/dividend-adjusted Yahoo Finance (`adjclose`, `adjusted_total_return`) + Binance Spot/Perp (funding, OI, L/S ratio) + official FRED CSV series (`DFII10`, `BAMLH0A0HYM2`, `DTWEXBGS`, `VIXCLS`, `DGS2`, `FEDFUNDS`, `CPIAUCSL`) |
| **SEC & Primary Evidence** | `fetch_company_fundamentals`, `fetch_sec_filings`, `fetch_primary_evidence`, `audit_evidence_sources` | Audited SEC EDGAR XBRL GAAP filings (10-K/10-Q/8-K) + 6-stage noise-filtered primary releases with primary-data claim verification |
| **Quantitative Proof** | `run_quant_attribution`, `discover_cross_asset_drivers`, `query_knowledge_graph`, `run_quant_analysis`, `run_portfolio_stress_test` | Ridge/OLS attribution + Benjamini-Hochberg FDR + residual isolation; VM math sandbox (Granger F-test, partial correlation, out-of-sample checks, event study AR/CAR, DCF/IRR); Ledoit-Wolf shrinkage covariance ($\hat{\Sigma}$), risk contribution, 95% VaR/CVaR with explicit tail-risk caveats |
| **Universe, Look-Through, Tax & Learning Loop** | `screen_investment_universe`, `investor_financial_picture`, `analyze_portfolio_lookthrough`, `score_investment_decision`, `knowledge_loop` | Mandate-filtered 20-instrument multi-asset screener; Direct + ETF + Mutual-Fund (`VFIAX`/`FXAIX`/`SWPPX`) look-through with coverage `%` & as-of dates; **5-Gate Engine** + **Jurisdiction Tax Rules (`US`/`IN`/`UK`/`SG`)** + **Alternative Opportunity-Cost Comparator** (T-Bills vs. High-APR Debt vs. Broad ETF vs. Overweight Trim); **2×2 Process-vs-Outcome & Point-in-Time Learning Loop** |

### C. 5-Gate Sequential Recommendation Engine, Jurisdiction Tax & Opportunity Cost
Every buy/sell/rebalance evaluation (`DecisionScoringService` + `TaxCostService` + `OpportunityCostService`) passes through **5 sequential gates** before ranking — a high research score can **never** override a failed safety, data-quality, suitability, or concentration gate:

1. **Gate 1 — Data Quality & Profile Freshness:** Blocks actionable entries on critical stale-filing or accounting-sanity errors, and flags stale/self-reported investor profiles (`> 90` days via `DataProvenanceSchema`).
2. **Gate 2 — Investment Quality:** Auto-normalized multi-factor composite score across fundamentals, valuation, quality, momentum, event, portfolio fit, and risk-adjusted return.
3. **Gate 3 — Investor Suitability:** Enforces hard exclusions, emergency cash runway floor (months), and objective Financial Risk Capacity.
4. **Gate 4 — Portfolio Impact (Direct + ETF/Mutual-Fund Look-Through + Full Sleeve Caps):** Computes true single-issuer exposure across direct shares + ETFs + mutual funds **and** aggregates full category sleeves (e.g., `IAU + GLD` against `maxCommoditiesPct`, `BTC + ETH` against `maxCryptoPct`).
5. **Gate 5 — Opportunity, Timing, Jurisdiction Tax & Opportunity-Cost Comparison:**
   - Flags expensive valuations (`Hold / Monitor`) and high volatility (`staged_tranches`).
   - Applies **jurisdiction-specific tax & wash-sale rules**: `US` (365d LTCG + IRS 30-day wash-sale), `IN` (365d equity / 730d non-equity + 30% VDA crypto + **no wash-sale**), `UK` (HMRC 30-day bed-and-breakfasting), and `SG` (0% CGT exempt).
   - Benchmarks every proposed trade against **Short-Term T-Bills (`SGOV`)**, **Highest-APR Debt Paydown**, **Broad Index ETF (`VOO`/`VTI`)**, and **Trimming an Active Look-Through Overweight Breach**.
   - Caps position size at `min(Risk Budget, Cash Runway Headroom, Concentration Cap Headroom)`.

### D. Official Gemini Human-in-the-Loop (HITL) Pause, Paper Execution & 1-Click Rollback
- When Gemini calls `stage_portfolio_action` (`buy`, `sell`, `rebalance`, `update_trigger`, `update_constraints`, or `advisory_only`), `GeminiAgentRuntime` **immediately intercepts the `functionCall`**, persists the exact `Content[]` + `thoughtSignature` + `functionCall.id` checkpoint to disk, and **pauses with zero premature output**.
- In the docked **Approval Tray** (`ApprovalDock`), Option 1 explicitly states whether approving will **Paper-Execute** on `profile.json` or record an **Advisory Preview**.
- **On Approve:** `PaperExecutionService` deterministically updates `profile.json` (cash, holdings, exact weights, proportional shares/cost basis, wash-sale loss tracking, or review trigger), saves a full `beforeProfileSnapshot` + signed before/after audit manifest, and resumes Gemini live via `functionResponse(id, name, response)`.
- **On Reject:** Zero portfolio changes are made; Gemini resumes with your exact rejection and advisor note.
- **1-Click Rollback:** Expanding any approved paper-trade card exposes **Undo Paper Trade** (`POST /api/approvals/[approvalId]/rollback`), restoring exact pre-trade holdings/cash/triggers and writing a signed rollback manifest.

---

## 3. What Meridian Checks Before Showing the Final Answer

Before finalizing any assistant message, Meridian runs **6 automated post-generation checks**:

1. **Deterministic PII, Prompt-Injection & Financial Compliance Guard (`PiiSafetyGuardService`):**
   - Sits *outside* the LLM boundary (OWASP Agentic Top 10 **ASI01/ASI02/ASI03/ASI06** & **LLM01/LLM02**): redacts US SSN, India PAN/Aadhaar, Luhn-validated cards, IBAN/bank accounts, API keys/JWTs, emails, phones, and internal `inv_...` IDs across uploads, persistent memory, and responses; blocks memory poisoning; checks cross-investor tenant isolation; and flags prohibited guaranteed-return claims.
2. **Data Quality & Accounting Sanity Guard (`DataQualityGuardService`):**
   - Stale SEC filings (`> 460` days), stale/self-reported profiles (`> 90` days), abnormal net profit margins (`> 95%` or `< -250%`), negative revenue/cash, low sample bars (`< 5`), extreme single-day non-crypto jumps (`> 35%`), and FRED macro date lag (`>= 4` days).
3. **Context-Bound Numerical & URL Grounding Verifier (`OutputVerificationService`):**
   - Extracts every dollar figure, percentage, basis points (`bps`), and `https://` URL in Gemini's prose and verifies unit/kind compatibility (dimensionless scores never verify dollars; `bps` converts accurately by `÷100` to `%`) **plus active-clause symbol binding** (catching cross-asset misattribution like assigning `NVDA`'s drawdown to `GLD`).
4. **Grounded Devil's Advocate Risk Critic (`DevilAdvocateCriticAdapter`):**
   - Independent second-pass review grounded on deterministic `verifiedFacts`, outputting `verdict` (`sound` | `caution` | `overstated`), `bearCase`, `blindSpots[]`, `invalidationTrigger`, and `constraintCheckPassed`.
5. **Portfolio & Mandate Consistency:**
   - Recomputes guardrail status and look-through exposures directly from structured investor state.
6. **Immutable Point-in-Time Run Snapshot (`FsRunSnapshotStore` + Postgres mirror):**
   - Freezes `promptHash` (SHA-256), `marketDataAsOf`, `investorProfileAsOf`, `modelProvider`, tools executed, source URLs, grounding %, critic verdict, and data-quality warnings for look-ahead-free audits on `/activity`.

---

## 4. What Appears in the Final Response UI

From top to bottom inside a research thread (`ChatTimeline`):

1. **Client-Safe Work Trace (`WorkTraceDropdown`):** Shows structured tool checks, inputs, outputs, and latencies by default (`Worked for 7.3s › · 8 verified checks`), keeping raw private model reasoning hidden behind an opt-in `"Show raw model reasoning (N dev notes)"` debug toggle.
2. **Approval / Paper-Ledger Audit Row (`ApprovalCard`) & Docked Tray (`ApprovalDock`):** Docked numbered decision tray while pending; compact 1-line decision receipt with expandable details and **Undo Paper Trade** once resolved.
3. **Advisory Analysis (`Markdown`):** Investor-specific institutional memo with verified primary links, downside risks, and invalidation triggers.
4. **Deterministic Inline SVG Visual Briefs (`VisualBriefPanel` — rendered strictly from live tool payloads):**
   - **`PriceSparklineCard`**: Hoverable SVG adjusted-price window, peak-to-trough drawdown band, and clickable **Pinned Primary Releases**.
   - **`AttributionChartCard`**: Factor contribution waterfall (solid = BH-FDR statistically significant; amber = unexplained residual).
   - **`PortfolioGuardrailsCard`**: 4-card mandate guardrail strip (`Emergency Runway`, `Single Stock Cap`, `Commodities Sleeve`, `Digital Assets`) + dollar impact / dip-buy headroom.
   - **`DecisionGatesCard`**: 5-column Gate pass/caution/fail strip (`G1`–`G5`), Risk-Budget Position Sizing bar, **Layer 9 Jurisdiction Tax & Cost** summary, and **Opportunity Cost** alert row.
   - **`CausalChainDrawer`**: Collapsible direct & indirect cross-asset driver map with correlations, significance, and multi-hop paths.
5. **Expandable Audit Receipt (`VerificationBadge`):** Pill bar showing Grounding Rate (`Verified X/Y`), Risk Critic verdict, and Source Count — expands to show Devil's Advocate counter-case, safety/data-quality warnings, exact claim-to-tool provenance, and clickable primary source URLs.
6. **One-Click Exports & Track Record Lifecycle:** Top bar **IC Brief** (printable PDF HTML + Markdown `.md`) and `/track-record` 2×2 **Process-vs-Outcome** quadrant pills, Thesis Lifecycle (`intact` / `review due` / `tripped`), and benchmark excess return (`α`).

---

## 5. Additional Platform Features

- **Investor Onboarding, Portfolio Editor & Safe Deletion:** Click **New Investor** on `/investors` (guided cash-flow preview + CSV import) or **Edit** in the investor drawer (including two-step **Delete Profile**).
- **Live Mark-to-Market Valuation (`Live Quotes` in Drawer):** Computes real-time `shares × livePrice` portfolio value, unrealized P&L (`$` and `%`), live per-holding weights, live-weighted Mandate Guardrails, and live ETF look-through alerts (`GET /api/investors/[investorId]/valuation`).
- **Read-Only Brokerage Sync (`Sync` in Drawer):** Auto-detects **Fidelity, Charles Schwab, Interactive Brokers, Vanguard, Robinhood**, and generic CSV exports (including cash sweeps like `SPAXX`, `VMFXX`, `SWVXX`) OR connects strictly read-only to **Alpaca Markets API v2** (Paper or Live `GET /v2/account` + `GET /v2/positions`) with **Preview Diff** before applying.
- **Threshold-Only Proactive Monitor & Scheduled Webhook Push:** On `/investors`, scans live Yahoo/Binance bars on demand (displaying exact latency and per-ticker 30D moves), exports Markdown **Digest**, and pushes threshold-only alerts (`hasMaterialAlerts === true` only — zero routine spam) to **Slack, Discord, or any HTTPS webhook** via **Push Alert** or weekday cron (`vercel.json` → `GET /api/monitor/digest?live=true&push=true`).
- **Durable Dual-Mode Storage (No Auth Friction):** Persists threads, messages, approvals/rollback snapshots, audit logs, playbooks, decision ledgers, and frozen run snapshots to local JSONL (`.meridian-data/`) out of the box — and automatically mirrors every write to **PostgreSQL via Drizzle ORM** whenever `DATABASE_URL` is configured.

---

## Quick Start

```bash
npm install
cp .env.example .env
# Configure Vertex AI (default: aisre-509712 / gemini-4-argon) or GEMINI_API_KEY
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Seeded profiles (**David Chen** — Conservative Capital Preservation; **Elena Vance** — Growth / Tactical) are ready immediately, and you can create your own isolated profile via **New Investor**.

### Optional PostgreSQL Setup (Drizzle ORM)

```bash
# Start Postgres (or point DATABASE_URL to Neon / Supabase)
docker compose up -d postgres
npm run db:push
```

Check live runtime and storage status anytime at `GET /api/health` (`storageMode: "postgres+local"` vs. `"local-jsonl"`).

---

## Key API Routes

| Route | Purpose |
|---|---|
| `GET / POST /api/investors` | List all investor profiles / create new isolated investor workspace |
| `GET / PATCH / DELETE /api/investors/[investorId]` | Load context, update profile or living memory, or delete investor |
| `GET /api/investors/[investorId]/valuation` | Live mark-to-market (`shares × livePrice`), unrealized P&L, live ETF look-through & live guardrails |
| `POST /api/investors/[investorId]/sync-broker` | Read-only Alpaca API or Fidelity/Schwab/IBKR CSV sync (`dryRun` diff preview + apply) |
| `POST /api/investors/[investorId]/files` | UTF-8 text/CSV/JSON upload (2 MB guard, binary rejection, audit logged) |
| `POST /api/threads/[threadId]/runs` & `GET /api/runs/[runId]/events` | Start Gemini 4 analysis & stream live SSE thinking/tools/text |
| `POST /api/approvals/[approvalId]/decision` & `.../rollback` | Approve (paper-execute + HITL resume), reject, or 1-click undo paper trade |
| `GET /api/threads/[threadId]/memo?format=html\|markdown` | Printable PDF HTML or Markdown Investment Committee Brief |
| `GET /api/monitor?live=true` & `GET / POST /api/monitor/digest` | Threshold-only live market trigger scan, Markdown/JSON digest, and Slack/Discord/HTTPS webhook push |
| `GET /api/snapshots`, `/api/audit`, `/api/track-record`, `/api/health` | Frozen point-in-time snapshots, audit trail, Brier calibration scorecard, and DB/runtime health |

---

## 6. 2026 Agent Evaluation & Security Red-Teaming Guide

Meridian follows modern 2026 agentic evaluation best practices—grading **trajectories + outcomes separately**, measuring **$\text{pass}^k$ multi-rollout reliability**, enforcing **deterministic code graders outside the LLM boundary**, and mapping adversarial security red-teaming to **OWASP Top 10 for Agentic Applications (ASI01–ASI10)** and **LLM01/LLM02**:

| Eval Suite | File | What It Measures |
|---|---|---|
| **Institutional Trust Benchmarks (20 evals)** | `src/evals/benchmark.test.ts` | Numerical grounding, anti-hallucination, suitability gates, Granger causality, partial correlation, event study AR/CAR, wash-sale chaining, and data-quality sanity |
| **Empirical Engineering Audit (4 audits)** | `src/evals/engineering-audit.test.ts` | 150-article labelled noise benchmark (100% noise drop, 0% false merge across 30 unlisted companies), cross-asset/unit-strict numeric verification, multi-jurisdiction (`US`/`IN`/`UK`/`SG`) 5-gate matrix, and Point-in-Time 2×2 learning loop |
| **OWASP Agent Safety, PII & $\text{pass}^5$ Red-Team (6 evals)** | `src/evals/agent-safety-eval.test.ts` | Deterministic PII/secret redaction (SSN, PAN, Aadhaar, Luhn cards, IBAN, keys) with 0% market-data false positives, 0% Attack Success Rate on direct/indirect prompt injection & ASI06 memory poisoning, ASI03 cross-investor tenant isolation, ASI02 VM sandbox escape + SSRF blocking, FINRA/EU AI Act compliance & anti-sycophancy, and 100% `pass^5` trajectory+outcome consistency |
| **Live External Feed Audit (opt-in)** | `src/evals/live-feed-audit.test.ts` | Real-world health & latency check against live Fed/BoE/BLS/SEC RSS, Google News wire fallback, SEC EDGAR/XBRL, FRED CSV, Yahoo `adjclose`, and Binance |
| **Live Browser E2E Suite (4 flows)** | `e2e/meridian-live.spec.ts` | Full Chromium end-to-end checks: `/investors` live valuation, real multi-tool Gemini streaming + client-safe Work Trace + Opportunity Cost card, `/track-record` live outcome evaluation, and stateful onboarding → Broker CSV sync → PII-redacting upload → RBAC 403 → safe deletion |

---

## Verification & Quality Gates

```bash
npm run typecheck                     # TypeScript strict check
npm test                              # Full unit, integration & offline eval suites
npm run test:evals                    # All 30 offline trust, engineering & OWASP safety evals
LIVE_FEED_AUDIT=1 npm run test:evals  # Includes live RSS/SEC/FRED/Yahoo/Binance reality check
npm run test:e2e                      # Live Playwright E2E suite (requires `npm run dev`)
npm run lint                          # ESLint (0 warnings)
npm run build                         # Production Next.js 16 Turbopack build
```
