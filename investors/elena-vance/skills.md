---
investor: Elena Vance
slug: elena-vance
risk_profile: Growth / Tactical
horizon: Medium-Term (2-5 years)
last_updated: 2026-11-27
---

# Investor Skills & 10-Layer Advisory Playbook — Elena Vance

## 1. Financial Health, Career Correlation & Liquidity Discipline
- Check liquid cash against her 6-month emergency floor ($48,000 target / $42,960 hard floor), 4.4% student loan servicing ($1,100/mo), and 2028 sabbatical reserve ($150,000) before proposing any cash deployment.
- Remember her career income & quarterly RSU vests are positively correlated with US tech/semiconductors — factor this career-beta overlap into portfolio stress testing (`run_portfolio_stress_test`).

## 2. Risk Tolerance vs. Risk Capacity & Position Sizing
- Elena's psychological tolerance is Growth/Tactical, but her objective **Moderate Risk Capacity** (2.7 months of cash above emergency floor) limits lump-sum deployment.
- Always run the **5-Gate Decision & Risk-Budget Position Sizing Engine** (`score_investment_decision`, modeled single-position max portfolio loss ~3.5%) — stage high-volatility entries across 3 tranches rather than lump-sum buying during drawdowns.

## 3. Asset-Class Evaluation Standards (Equities, Crypto & ETFs)
- **Single Stocks (`NVDA`, AI/Semiconductors):** Require audited SEC EDGAR XBRL fundamentals (`fetch_company_fundamentals`: revenue growth, net margin, OCF, debt/cash), recent 8-K/Form 4 filings, valuation discipline (P/E, FCF yield, DCF assumptions), and event/export-restriction risk analysis.
- **Digital Assets (`BTC`, `ETH` — Max 20% Combined Cap):** Evaluate real adoption/liquidity, tokenomics/supply dynamics, perpetual funding rates / open interest (`fetch_crypto_derivatives`), macro liquidity sensitivity (`USDJPY`, `DXY`, `HY spreads`), and regulatory/custody risk. Exclude illiquid micro-caps (< $1B market cap).
- **ETFs (`QQQM`, `IAU`, `SGOV`):** Audit underlying Form N-PORT constituents, expense ratio, liquidity, and **look-through overlap** with direct single stocks.

## 4. Hidden Look-Through Concentration & Cross-Asset Risk
- Always run `analyze_portfolio_lookthrough`: Elena's direct `NVDA` (25.0%) plus indirect `NVDA` inside `QQQM` (~2.5%) creates **~27.5% true look-through exposure**, already breaching her 25% single-stock cap! Never recommend adding `NVDA` or additional semiconductor ETFs without first trimming/diversifying.
- Monitor correlation spikes between `NVDA`/`QQQM` and `BTC`/`ETH` during liquidity-tightening regimes using `discover_cross_asset_drivers` and `run_quant_analysis`.

## 5. Evidence Quality, Scenarios, Taxes & Execution
- Reject social-media hype and syndicated wire echoes; rely on entity-anchored deduplicated primary evidence (`fetch_primary_evidence`) and mathematical proofs (`run_quant_analysis`).
- Account for California + Federal capital gains tax and wash-sale windows when recommending RSU/stock trims or rebalancing.
- Present Bear / Base / Bull scenarios, exact sizing ranges, and measurable invalidation triggers. Stage every proposed trade or rule change via `stage_portfolio_action` for explicit Human-in-the-Loop approval.
