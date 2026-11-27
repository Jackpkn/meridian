# Meridian — Institutional Financial Intelligence & AI Wealth Manager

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
   - Queries official institutional feeds first: **Federal Reserve, ECB, Bank of England, Bureau of Labor Statistics (BLS), and SEC Press Releases**, plus GDELT reputable wires (Reuters, Bloomberg, Financial Times, WSJ, AP) and optional allowlisted Tavily search. HTML tags and entities (e.g., `Board&#39;s`) are decoded cleanly at ingestion and render time.
2. **Canonical URL Normalization:**
   - Strips tracking noise (`utm_*`, `fbclid`, `gclid`, `ref`, `cmpid`), `/amp` suffixes, `www.`, and fragments so syndicated links collapse reliably.
3. **3-Tier Authority Classification:**
   - **`primary_official`**: `federalreserve.gov`, `sec.gov`, `fred.stlouisfed.org`, `bls.gov`, `bea.gov`, `treasury.gov`, `ecb.europa.eu`, `cmegroup.com`, `gold.org`, `cftc.gov`, `bis.org`, `imf.org`.
   - **`reputable_secondary`**: `reuters.com`, `bloomberg.com`, `ft.com`, `wsj.com`, `apnews.com`.
   - **`unverified_noise`**: Everything else (retail blogs, SEO clickbait aggregators, unverified chatter). Dropped when `dropUnverifiedNoise` is active and **retained in `auditTrailRejected`** with explicit rejection reasons.
4. **Syndication Collapse ($N$ copies → 1 Event Lineage) with Entity Guard:**
   - Uses **SHA-256 exact hashing**, **64-hash MinHash with 16-band LSH**, **64-bit SimHash**, and **3-word Jaccard shingles** to cluster wire reprints into a single lineage (so 5 outlets republishing 1 Reuters wire count as **1 lineage**, never 5 fake confirmations).
   - **Canonical Entity Fingerprinting (`Bm25LshService.entitiesCompatible`):** Extracts canonical tickers/macro entities (`NVDA`, `GOLD`, `FED`, `BOJ_JPY`, etc.) so template-similar stories about *different* companies (e.g., *"Apple beats Q3 earnings"* vs. *"Microsoft beats Q3 earnings"*) **never** merge.
   - **48-Hour Sliding Window Guard (`withinTimeWindow`):** Prevents historical articles from collapsing into breaking news.
5. **Temporal Causality Guard (`classifyTemporalRelation`):**
   - Compares each publication timestamp against the market move window (`moveStartIso` → `moveEndIso`):
     - `pre_move_catalyst` — published **before** the move started (ranked #1).
     - `concurrent_window` — published during the move window.
     - `post_hoc_commentary` — written **after** the move (explicitly flagged so ex-post narrative commentary is never presented as root cause).
6. **Okapi BM25 Lexical Ranking + Atomic Claims & Conflict Detection:**
   - Ranks exact financial terms, tickers, and GAAP/macro identifiers via BM25, extracts atomic claims, and explicitly surfaces opposing directional claims in `conflicts[]`.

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
| **Live Market & Macro** | `fetch_market_price_window`, `fetch_macro_drivers`, `fetch_crypto_derivatives` | Live Yahoo Finance + Binance Spot/Perp (funding, OI, L/S ratio) + official FRED CSV series (`DFII10`, `BAMLH0A0HYM2`, `DTWEXBGS`, `VIXCLS`, `DGS2`, `FEDFUNDS`, `CPIAUCSL`) |
| **SEC & Primary Evidence** | `fetch_company_fundamentals`, `fetch_sec_filings`, `fetch_primary_evidence`, `audit_evidence_sources` | Audited SEC EDGAR XBRL GAAP filings (10-K/10-Q/8-K) + 6-stage noise-filtered primary releases |
| **Quantitative Proof** | `run_quant_attribution`, `discover_cross_asset_drivers`, `query_knowledge_graph`, `run_quant_analysis`, `run_portfolio_stress_test` | Ridge/OLS attribution + Benjamini-Hochberg FDR + residual isolation; VM math sandbox (Granger F-test, partial correlation, out-of-sample checks, event study AR/CAR, DCF/IRR); Ledoit-Wolf shrinkage covariance ($\hat{\Sigma}$), risk contribution, 95% VaR/CVaR, multi-scenario wealth stress tests |
| **Suitability, Look-Through & Tax** | `investor_financial_picture`, `analyze_portfolio_lookthrough`, `score_investment_decision`, `knowledge_loop` | Live Yahoo cookie+crumb ETF top holdings (with Form N-PORT fallback), Risk Tolerance vs. Financial Risk Capacity, **5-Gate Sequential Recommendation Engine**, **Constrained Risk-Budget Position Sizing**, **Layer 9 Tax/Cost/Wash-Sale Engine**, and Brier-calibrated thesis tracking |

### C. 5-Gate Sequential Recommendation Engine & Layer 9 Tax/Friction
Every buy/sell/rebalance evaluation (`DecisionScoringService` + `TaxCostService`) passes through **5 sequential gates** before ranking — a high research score can **never** override a failed safety, data-quality, suitability, or concentration gate:

1. **Gate 1 — Data Quality:** Blocks actionable entries on critical stale-filing or accounting-sanity errors.
2. **Gate 2 — Investment Quality:** Auto-normalized multi-factor composite score across fundamentals, valuation, quality, momentum, event, portfolio fit, and risk-adjusted return.
3. **Gate 3 — Investor Suitability:** Enforces hard exclusions (e.g., 0% crypto/leverage for Conservative profiles), emergency cash runway floor (months), and objective Financial Risk Capacity.
4. **Gate 4 — Portfolio Impact (Direct + ETF Look-Through):** Computes true single-issuer exposure combining direct shares + underlying ETF weights (e.g., catching Elena Vance's `NVDA` direct `25%` + `QQQM` `2.48%` = `27.48% > 25%` cap).
5. **Gate 5 — Opportunity, Timing & Layer 9 Tax/Cost Friction:**
   - Flags expensive valuations (`Hold / Monitor`) and high volatility (`staged_tranches`).
   - Computes **STCG (`< 365d`) vs. LTCG (`>= 365d`) capital gains tax drag** from lot `costBasisUsd` & `acquiredAt`.
   - Checks `recentLossSales` for **30-day IRS wash-sale collisions**.
   - Estimates **liquidity-tier slippage bps** and **annual ETF expense-ratio drag**.
   - Caps position size at `min(Risk Budget, Cash Runway Headroom, Concentration Cap Headroom)`.

### D. Official Gemini Human-in-the-Loop (HITL) Pause, Paper Execution & 1-Click Rollback
- When Gemini calls `stage_portfolio_action` (`buy`, `sell`, `rebalance`, `update_trigger`, `update_constraints`, or `advisory_only`), `GeminiAgentRuntime` **immediately intercepts the `functionCall`**, persists the exact `Content[]` + `thoughtSignature` + `functionCall.id` checkpoint to disk, and **pauses with zero premature output**.
- In the docked **Approval Tray** (`ApprovalDock`), Option 1 explicitly states whether approving will **Paper-Execute** on `profile.json` or record an **Advisory Preview**.
- **On Approve:** `PaperExecutionService` deterministically updates `profile.json` (cash, holdings, exact weights, proportional shares/cost basis, wash-sale loss tracking, or review trigger), saves a full `beforeProfileSnapshot` + signed before/after audit manifest, and resumes Gemini live via `functionResponse(id, name, response)`.
- **On Reject:** Zero portfolio changes are made; Gemini resumes with your exact rejection and advisor note.
- **1-Click Rollback:** Expanding any approved paper-trade card exposes **Undo Paper Trade** (`POST /api/approvals/[approvalId]/rollback`), restoring exact pre-trade holdings/cash/triggers and writing a signed rollback manifest.

---

## 3. What Meridian Checks Before Showing the Final Answer

Before finalizing any assistant message, Meridian runs **5 automated post-generation checks**:

1. **Data Quality & Accounting Sanity Guard (`DataQualityGuardService`):**
   - Stale SEC filings (`> 460` days), abnormal net profit margins (`> 95%` or `< -250%`), negative revenue/cash, low sample bars (`< 5`), extreme single-day non-crypto jumps (`> 35%`, catching unadjusted splits/bad ticks), and FRED macro date lag (`>= 4` days behind live quotes).
2. **Post-Generation Numerical & URL Grounding Verifier (`OutputVerificationService`):**
   - Extracts **every** dollar figure (`$...`), percentage (`%`), basis points (`bps`), and `https://` URL in Gemini's text.
   - Matches each claim against the verified ground-truth pool built strictly from **this turn's live tool outputs** plus the investor's verified profile and `.md` policy files (using closest relative distance, sign-aware tie-breaking, and normalized URL equality).
   - Assigns `verified` / `partial` / `ungrounded` and explicitly lists any unverified claims with reasons.
3. **Grounded Devil's Advocate Risk Critic (`DevilAdvocateCriticAdapter`):**
   - Independent second-pass review grounded on deterministic `verifiedFacts` from this turn's tools, outputting `verdict` (`sound` | `caution` | `overstated`), `bearCase`, `blindSpots[]`, `invalidationTrigger`, and `constraintCheckPassed`.
4. **Portfolio & Mandate Consistency:**
   - Recomputes guardrail status and look-through exposures directly from structured investor state.
5. **Immutable Point-in-Time Run Snapshot (`FsRunSnapshotStore` + Postgres mirror):**
   - Freezes `promptHash` (SHA-256), `marketDataAsOf`, `investorProfileAsOf`, `modelProvider`, tools executed, source URLs, grounding %, critic verdict, and data-quality warnings for look-ahead-free audits on `/activity`.

---

## 4. What Appears in the Final Response UI

From top to bottom inside a research thread (`ChatTimeline`):

1. **Work Trace Toggle (`WorkTraceDropdown`):** Frameless inline summary (e.g., `Worked for 11.4s › · 5 checks · 3 thoughts`). Expands to inspect every reasoning step and tool payload/latency.
2. **Approval / Paper-Ledger Audit Row (`ApprovalCard`) & Docked Tray (`ApprovalDock`):** Docked numbered decision tray while pending; compact 1-line decision receipt with expandable details and **Undo Paper Trade** once resolved.
3. **Advisory Analysis (`Markdown`):** Investor-specific institutional memo with verified primary links, downside risks, and invalidation triggers.
4. **Deterministic Inline SVG Visual Briefs (`VisualBriefPanel` — rendered strictly from live tool payloads):**
   - **`PriceSparklineCard`**: Hoverable SVG price window, peak-to-trough drawdown band, and clickable **Pinned Primary Releases** on the timeline.
   - **`AttributionChartCard`**: Factor contribution waterfall (solid = BH-FDR statistically significant; amber = unexplained residual).
   - **`PortfolioGuardrailsCard`**: 4-card mandate guardrail strip (`Emergency Runway`, `Single Stock Cap`, `Commodities Sleeve`, `Digital Assets`) + dollar impact / dip-buy headroom.
   - **`DecisionGatesCard`**: 5-column Gate pass/caution/fail strip (`G1`–`G5`), Risk-Budget Position Sizing bar, and **Layer 9 Tax & Cost** summary (STCG/LTCG drag, slippage, ETF ER, wash-sale warning).
   - **`CausalChainDrawer`**: Collapsible direct & indirect cross-asset driver map with correlations, significance, and multi-hop paths.
5. **Expandable Audit Receipt (`VerificationBadge`):** Pill bar showing Grounding Rate (`Verified X/Y` or flagged count), Risk Critic verdict, and Source Count — expands to show Devil's Advocate counter-case, data-quality warnings, exact claim-to-tool provenance, and clickable primary source URLs.
6. **One-Click Exports:** Top bar **IC Brief** (printable PDF HTML with `@media print` styling) and Markdown `.md` download.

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

## Verification & Quality Gates

```bash
npm run typecheck    # TypeScript strict check
npm test             # 24 unit/integration test files (79 tests)
npm run test:evals   # 8 institutional benchmark suites (20 evals)
npm run lint         # ESLint (0 warnings)
npm run build        # Production Next.js 16 Turbopack build
```
