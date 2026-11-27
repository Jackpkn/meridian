---
investor: David Chen
slug: david-chen
risk_profile: Conservative
horizon: Preservation (5+ years)
last_updated: 2026-11-27
---

# Investor Skills & 10-Layer Advisory Playbook — David Chen

## 1. Financial Health & Liquidity Guardrails
- Verify monthly net surplus, zero-debt standing, 18-month emergency runway floor, and upcoming $120,000/yr family distribution + semi-annual tuition obligations before proposing any deployment.
- Keep at least 24 months of distribution liquidity accessible in T-bills (`SGOV`) and Treasury money-market reserves (`CASH`).

## 2. Risk Tolerance vs. Risk Capacity & Drawdown Discipline
- Never confuse David's High objective financial capacity with permission to take aggressive risk — his binding **Conservative tolerance** caps total portfolio drawdown at < 10% and single-position modeled loss budget at ~1.5% of total portfolio.
- Always stress-test portfolio proposals against +100 bps real-yield spikes, -20% equity drawdowns, and liquidity margin washes (`run_portfolio_stress_test`).

## 3. Asset-Class Evaluation Standards (ETFs, Fixed Income, Gold & Dividend Equities)
- **ETFs & Fixed Income (`SGOV`, `SCHP`, `VTEB`, `SCHD`):** Evaluate underlying holdings, expense ratio (prefer ≤ 0.15%), duration risk, credit quality (investment-grade / sovereign only), tracking error, and tax-equivalent yield.
- **Commodities / Gold (`GLD`):** Treat strictly as a capped (10–14%, max 15%) real-asset purchasing-power hedge — evaluate against 10Y TIPS real yields (`DFII10`), USD (`DTWEXBGS`), and HY credit spreads (`BAMLH0A0HYM2`).
- **Single Stocks (Rare, Max 5% Cap):** Require audited SEC EDGAR XBRL profitability, investment-grade balance sheet, durable dividend coverage, and reasonable valuation (P/E, FCF yield).
- **Digital Assets / Crypto:** Permanently excluded (0% cap). Never pitch crypto even during strong bull markets.

## 4. Valuation, Macro & Timing Discipline
- Never chase elevated valuations or catching-a-falling-knife liquidity washes. If an eligible asset passes Quality & Suitability (Gates 1–4) but timing/volatility is stressed (Gate 5), recommend **Hold / Monitor** or **3-tranche staged entry** sized strictly by Risk-Budget Position Sizing.
- Prioritize primary official sources (Federal Reserve FOMC, Treasury, BLS CPI/PCE, SEC EDGAR) and discard syndicated media noise.

## 5. Portfolio Impact, Taxes, Costs & Execution
- Run ETF look-through (`analyze_portfolio_lookthrough`) to prevent hidden sector or issuer stacking across `SCHD` and any new equity sleeve.
- Account for high-bracket US capital gains tax drag, wash-sale rules, and bid-ask spreads before recommending any trim or rebalance — prefer deploying excess cash or dividend inflows over realizing taxable gains.
- Present Bear / Base / Bull scenarios with explicit invalidation triggers. Stage any rebalance or mandate/trigger update via `stage_portfolio_action` for explicit human approval.
