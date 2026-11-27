# Meridian — Financial Intelligence & AI Wealth Manager

**Meridian** is a modular, SOLID-architected multi-investor AI wealth management platform built around the 5-step Financial Intelligence Root-Cause Pipeline: live market price windows, official Federal Reserve (FRED) macro data, multivariate OLS quantitative attribution with residual isolation, noise/duplicate-filtered primary releases, and investor-specific suitability & controlled approval gates.

## Quick Start

```bash
npm install
# Preconfigured in .env for Vertex AI project aisre-509712 (global) with gemini-4-argon
# Switch to gemini-4-neon or add GEMINI_API_KEY failover anytime via .env
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the isolated investor workspaces (**Elena Vance** and **David Chen**). Gemini 4 (`gemini-4-argon` on Vertex AI `aisre-509712`) dynamically selects whichever live market, macro, derivatives, SEC EDGAR, cross-asset discovery, evidence-audit, suitability, or approval-staging tools fit each question.

## 5-Step Root-Cause Pipeline

1. **Live Price & Move Window** (`fetch_market_price_window`) — Yahoo Finance / Stooq (Gold, ETFs, Equities) + Binance Public API (Crypto).
2. **Official Macro Series** (`fetch_macro_drivers`) — St. Louis Fed FRED (`DFII10` 10Y TIPS real yield, `DTWEXBGS` Broad USD, `DGS2`, `T10YIE`).
3. **Quant Attribution & Residual Isolation** (`run_quant_attribution`) — `QuantAttributionService` computes multivariate OLS betas, rolling correlations, Benjamini-Hochberg FDR p-values, and explicit unexplained residual %.
4. **Noise-Filtered Primary Evidence** (`fetch_primary_evidence`, `audit_evidence_sources`) — Official Fed/ECB/BLS/SEC RSS feeds (+ optional domain-locked Tavily search) passed through `EvidenceAuditService` (URL canonicalization, SHA-256 + shingle syndication collapse, unverified-noise rejection, and pre-move vs post-hoc temporal guard).
5. **Investor Impact & Controlled Action** (`investor_financial_picture`) — Exact dollar P&L, dip-buy headroom, hard exclusion enforcement, and approval-gated action previews.

## Checks

```bash
npm run typecheck
npm test
npm run lint
npm run build
```
