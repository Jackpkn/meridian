"use client";

import React, { useState } from "react";
import { Plus, Trash2, Upload, X } from "lucide-react";
import type { AdvisorRole } from "@/core/domain/conversation";
import type { InvestorProfile } from "@/core/domain/investor";
import { formatCurrency } from "@/lib/cn";

interface HoldingDraft {
  symbol: string;
  name: string;
  assetClass: string;
  marketValue: string;
  shares: string;
  costBasisUsd: string;
  acquiredAt: string;
  expenseRatioBps: string;
}

interface InvestorOnboardingModalProps {
  mode: "create" | "edit";
  role: AdvisorRole;
  existingProfile?: InvestorProfile;
  onClose: () => void;
  onSaved: (investorId: string, primaryThreadId?: string) => void;
  onDeleted?: (investorId: string) => void;
}

const ASSET_CLASSES = [
  "US Equity",
  "Single Stock",
  "Fixed Income",
  "Inflation-Linked",
  "Commodities",
  "Digital Assets",
  "Cash",
];

function parseCsvHoldings(raw: string): HoldingDraft[] {
  const rows: HoldingDraft[] = [];
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (/^symbol\s*,/i.test(line)) continue;
    const cols = line.split(",").map((c) => c.trim());
    if (cols.length < 2) continue;
    const symbol = cols[0].toUpperCase();
    // Support both "SYMBOL, VALUE" and "SYMBOL, NAME, ASSET_CLASS, VALUE, SHARES, COST_BASIS, ACQUIRED"
    if (cols.length === 2 && Number.isFinite(Number(cols[1]))) {
      rows.push({
        symbol,
        name: symbol,
        assetClass: symbol === "CASH" ? "Cash" : "US Equity",
        marketValue: String(Number(cols[1])),
        shares: "",
        costBasisUsd: "",
        acquiredAt: "",
        expenseRatioBps: "",
      });
    } else if (cols.length === 3 && Number.isFinite(Number(cols[2]))) {
      rows.push({
        symbol,
        name: symbol,
        assetClass: cols[1] || "US Equity",
        marketValue: String(Number(cols[2])),
        shares: "",
        costBasisUsd: "",
        acquiredAt: "",
        expenseRatioBps: "",
      });
    } else {
      const val = Number(cols[3] ?? cols[2] ?? 0);
      if (!Number.isFinite(val)) continue;
      rows.push({
        symbol,
        name: cols[1] || symbol,
        assetClass: cols[2] || "US Equity",
        marketValue: String(val),
        shares: cols[4] ?? "",
        costBasisUsd: cols[5] ?? "",
        acquiredAt: cols[6] ?? "",
        expenseRatioBps: cols[7] ?? "",
      });
    }
  }
  return rows;
}

export function InvestorOnboardingModal({
  mode,
  role,
  existingProfile,
  onClose,
  onSaved,
  onDeleted,
}: InvestorOnboardingModalProps) {
  const p = existingProfile;

  const [displayName, setDisplayName] = useState(p?.displayName ?? "");
  const [mandate, setMandate] = useState(
    p?.mandate ?? "Diversified Core Growth & Tax-Efficient Preservation"
  );
  const [riskProfile, setRiskProfile] = useState(p?.riskProfile ?? "Balanced Growth");
  const [horizon, setHorizon] = useState(p?.horizon ?? "Long-Term (5-10 years)");
  const [jurisdiction, setJurisdiction] = useState(p?.jurisdiction ?? "US");

  const [monthlyNetIncome, setMonthlyNetIncome] = useState(
    String(p?.income.monthlyNetIncome ?? 15000)
  );
  const [essentialLiving, setEssentialLiving] = useState(
    String(p?.outflows.essentialLiving ?? 5500)
  );
  const [debtAndMortgage, setDebtAndMortgage] = useState(
    String(p?.outflows.debtAndMortgage ?? 1200)
  );
  const [householdAndEducation, setHouseholdAndEducation] = useState(
    String(p?.outflows.householdAndEducation ?? 800)
  );
  const [recurringSubscriptions, setRecurringSubscriptions] = useState(
    String(p?.outflows.recurringSubscriptions ?? 300)
  );
  const [plannedGoalSavings, setPlannedGoalSavings] = useState(
    String(p?.outflows.plannedGoalSavings ?? 2000)
  );
  const [liquidCash, setLiquidCash] = useState(
    String(p?.portfolio.liquidCash ?? 85000)
  );

  const [minRunway, setMinRunway] = useState(
    String(p?.constraints.minEmergencyRunwayMonths ?? 9)
  );
  const [maxSingleStock, setMaxSingleStock] = useState(
    String(p?.constraints.maxSingleStockPct ?? 15)
  );
  const [maxCommodities, setMaxCommodities] = useState(
    String(p?.constraints.maxCommoditiesPct ?? 15)
  );
  const [maxCrypto, setMaxCrypto] = useState(
    String(p?.constraints.maxCryptoPct ?? 10)
  );
  const [exclusionsText, setExclusionsText] = useState(
    p?.constraints.exclusions.join(", ") ?? "leverage, margin_borrowing, illiquid_altcoins"
  );
  const [stcgPct, setStcgPct] = useState(
    String(p?.taxProfile?.shortTermCapGainsPct ?? 32)
  );
  const [ltcgPct, setLtcgPct] = useState(
    String(p?.taxProfile?.longTermCapGainsPct ?? 15)
  );
  const [nextReviewTrigger, setNextReviewTrigger] = useState(
    p?.nextReviewTrigger ??
      "Any core holding drops > 8% in 30 days or emergency runway drops below floor"
  );
  const [goalsSummary, setGoalsSummary] = useState("");

  const [holdings, setHoldings] = useState<HoldingDraft[]>(
    p
      ? p.portfolio.holdings
          .filter((h) => h.symbol.toUpperCase() !== "CASH")
          .map((h) => ({
            symbol: h.symbol,
            name: h.name,
            assetClass: h.assetClass,
            marketValue: String(h.marketValue),
            shares: h.shares !== undefined ? String(h.shares) : "",
            costBasisUsd: h.costBasisUsd !== undefined ? String(h.costBasisUsd) : "",
            acquiredAt: h.acquiredAt ?? "",
            expenseRatioBps:
              h.expenseRatioBps !== undefined ? String(h.expenseRatioBps) : "",
          }))
      : [
          {
            symbol: "VOO",
            name: "Vanguard S&P 500 ETF",
            assetClass: "US Equity",
            marketValue: "180000",
            shares: "320",
            costBasisUsd: "145000",
            acquiredAt: "2024-03-15",
            expenseRatioBps: "3",
          },
          {
            symbol: "SGOV",
            name: "iShares 0-3 Month Treasury Bond ETF",
            assetClass: "Fixed Income",
            marketValue: "75000",
            shares: "745",
            costBasisUsd: "74800",
            acquiredAt: "2025-02-01",
            expenseRatioBps: "9",
          },
          {
            symbol: "GLD",
            name: "SPDR Gold Shares",
            assetClass: "Commodities",
            marketValue: "35000",
            shares: "142",
            costBasisUsd: "29000",
            acquiredAt: "2024-09-10",
            expenseRatioBps: "40",
          },
        ]
  );

  const [showCsv, setShowCsv] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDeleteInvestor = async () => {
    if (!p || role === "VIEWER") return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/investors/${p.investorId}`, {
        method: "DELETE",
        headers: { "x-advisor-role": role },
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { message?: string };
        setError(d.message || "Failed to delete investor profile.");
        return;
      }
      onDeleted?.(p.investorId);
    } finally {
      setDeleting(false);
    }
  };

  const num = (v: string) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  const essentialOut =
    num(essentialLiving) +
    num(debtAndMortgage) +
    num(householdAndEducation) +
    num(recurringSubscriptions);
  const totalOut = essentialOut + num(plannedGoalSavings);
  const surplus = num(monthlyNetIncome) - totalOut;
  const runwayMo = essentialOut > 0 ? num(liquidCash) / essentialOut : 0;
  const totalInvested = holdings.reduce((s, h) => s + num(h.marketValue), 0);
  const totalPortfolio = totalInvested + num(liquidCash);

  const handleImportCsv = () => {
    const parsed = parseCsvHoldings(csvText);
    if (parsed.length === 0) {
      setError("Could not parse any CSV rows. Expected: SYMBOL, Name, Asset Class, ValueUSD");
      return;
    }
    const cashRow = parsed.find((r) => r.symbol === "CASH");
    if (cashRow) setLiquidCash(cashRow.marketValue);
    const nonCash = parsed.filter((r) => r.symbol !== "CASH");
    if (nonCash.length > 0) setHoldings(nonCash);
    setShowCsv(false);
    setCsvText("");
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role === "VIEWER") return;
    if (!displayName.trim()) {
      setError("Investor name is required.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const cleanHoldings = holdings
        .filter((h) => h.symbol.trim() && num(h.marketValue) > 0)
        .map((h) => ({
          symbol: h.symbol.trim().toUpperCase(),
          name: h.name.trim() || h.symbol.trim().toUpperCase(),
          assetClass: h.assetClass || "US Equity",
          marketValue: num(h.marketValue),
          weightPct: 0,
          ...(h.shares.trim() ? { shares: num(h.shares) } : {}),
          ...(h.costBasisUsd.trim() ? { costBasisUsd: num(h.costBasisUsd) } : {}),
          ...(h.acquiredAt.trim() ? { acquiredAt: h.acquiredAt.trim() } : {}),
          ...(h.expenseRatioBps.trim() ? { expenseRatioBps: num(h.expenseRatioBps) } : {}),
        }));

      const exclusions = exclusionsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const taxProfile = {
        filingJurisdiction: jurisdiction.trim() || "US",
        shortTermCapGainsPct: num(stcgPct),
        longTermCapGainsPct: num(ltcgPct),
        recentLossSales: p?.taxProfile?.recentLossSales ?? [],
      };

      const constraints = {
        minEmergencyRunwayMonths: num(minRunway),
        maxSingleStockPct: num(maxSingleStock),
        maxCommoditiesPct: num(maxCommodities),
        maxCryptoPct: num(maxCrypto),
        exclusions,
      };

      if (mode === "create") {
        const res = await fetch("/api/investors", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-advisor-role": role,
          },
          body: JSON.stringify({
            displayName: displayName.trim(),
            mandate: mandate.trim(),
            jurisdiction: jurisdiction.trim() || "US",
            baseCurrency: "USD",
            riskProfile: riskProfile.trim(),
            horizon: horizon.trim(),
            monthlyNetIncome: num(monthlyNetIncome),
            essentialLiving: num(essentialLiving),
            debtAndMortgage: num(debtAndMortgage),
            householdAndEducation: num(householdAndEducation),
            recurringSubscriptions: num(recurringSubscriptions),
            plannedGoalSavings: num(plannedGoalSavings),
            liquidCash: num(liquidCash),
            holdings: cleanHoldings,
            liabilities: [],
            constraints,
            taxProfile,
            nextReviewTrigger: nextReviewTrigger.trim(),
            goalsSummary: goalsSummary.trim() || undefined,
          }),
        });
        const data = (await res.json()) as {
          profile?: InvestorProfile;
          threads?: Array<{ id: string }>;
          message?: string;
        };
        if (!res.ok || !data.profile) {
          setError(data.message || "Failed to create investor profile.");
          return;
        }
        onSaved(data.profile.investorId, data.threads?.[0]?.id);
      } else if (p) {
        const cashVal = num(liquidCash);
        const allHoldings = [
          ...cleanHoldings,
          {
            symbol: "CASH",
            name: "Liquid Cash Reserve",
            assetClass: "Cash",
            marketValue: cashVal,
            weightPct: 0,
          },
        ];
        const res = await fetch(`/api/investors/${p.investorId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-advisor-role": role,
          },
          body: JSON.stringify({
            profilePatch: {
              displayName: displayName.trim(),
              mandate: mandate.trim(),
              jurisdiction: jurisdiction.trim() || "US",
              riskProfile: riskProfile.trim(),
              horizon: horizon.trim(),
              income: {
                ...p.income,
                monthlyNetIncome: num(monthlyNetIncome),
              },
              outflows: {
                essentialLiving: num(essentialLiving),
                debtAndMortgage: num(debtAndMortgage),
                householdAndEducation: num(householdAndEducation),
                recurringSubscriptions: num(recurringSubscriptions),
                plannedGoalSavings: num(plannedGoalSavings),
              },
              portfolio: {
                totalValue: totalPortfolio,
                liquidCash: cashVal,
                holdings: allHoldings,
              },
              constraints,
              taxProfile,
              nextReviewTrigger: nextReviewTrigger.trim(),
            },
          }),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { message?: string };
          setError(errData.message || "Failed to update investor portfolio.");
          return;
        }
        onSaved(p.investorId);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-xl">
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-gold">
              {mode === "create" ? "Private Wealth Onboarding" : "Portfolio & Mandate Editor"}
            </div>
            <h2 className="font-serif text-lg font-medium text-ink">
              {mode === "create"
                ? "Create Isolated Investor Profile"
                : `Edit ${existingProfile?.displayName}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-muted-ink hover:bg-linen hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Live Computed Cash-Flow Preview Strip */}
          <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-rule bg-linen/40 p-3">
            <div>
              <div className="text-[10.5px] text-muted-ink">Total Portfolio</div>
              <div className="font-mono text-sm font-semibold text-ink tabular-nums">
                {formatCurrency(totalPortfolio)}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-muted-ink">Monthly Investable Surplus</div>
              <div className="font-mono text-sm font-semibold text-ink tabular-nums">
                {formatCurrency(surplus)}/mo
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-muted-ink">Emergency Cash Runway</div>
              <div className="font-mono text-sm font-semibold text-ink tabular-nums">
                {runwayMo.toFixed(1)} mo{" "}
                <span className="text-[10.5px] font-normal text-muted-ink">
                  (floor {minRunway} mo)
                </span>
              </div>
            </div>
          </div>

          {/* 1. Identity & Mandate */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium text-ink">Investor Name</span>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Rohan Mehta"
                className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-ink">Risk Profile</span>
              <input
                type="text"
                value={riskProfile}
                onChange={(e) => setRiskProfile(e.target.value)}
                placeholder="Conservative / Balanced / Growth"
                className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-ink">Investment Mandate</span>
              <input
                type="text"
                value={mandate}
                onChange={(e) => setMandate(e.target.value)}
                className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-ink">Time Horizon</span>
              <input
                type="text"
                value={horizon}
                onChange={(e) => setHorizon(e.target.value)}
                className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-ink">Tax Jurisdiction</span>
              <input
                type="text"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full rounded-lg border border-rule bg-paper px-3 py-1.5 text-ink"
              />
            </label>
          </div>

          {/* 2. Financial Health & Cash Flow (Layer 1) */}
          <div className="space-y-2">
            <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted-ink">
              Financial Health &amp; Cash Flow (Layer 1)
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { label: "Monthly Net Income ($)", val: monthlyNetIncome, set: setMonthlyNetIncome },
                { label: "Liquid Cash Reserve ($)", val: liquidCash, set: setLiquidCash },
                { label: "Essential Living ($/mo)", val: essentialLiving, set: setEssentialLiving },
                { label: "Debt / EMI ($/mo)", val: debtAndMortgage, set: setDebtAndMortgage },
                { label: "Household / Edu ($/mo)", val: householdAndEducation, set: setHouseholdAndEducation },
                { label: "Subscriptions ($/mo)", val: recurringSubscriptions, set: setRecurringSubscriptions },
                { label: "Goal Savings ($/mo)", val: plannedGoalSavings, set: setPlannedGoalSavings },
              ].map((f) => (
                <label key={f.label} className="space-y-1">
                  <span className="text-[11px] text-muted-ink">{f.label}</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-ink tabular-nums"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* 3. Holdings & Cost Basis Lots */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-ink">
                Holdings &amp; Tax Lots (Non-Cash)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsv((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rule bg-linen/50 px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-linen"
                >
                  <Upload className="h-3 w-3 text-accent" />
                  <span>Paste CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setHoldings((prev) => [
                      ...prev,
                      {
                        symbol: "",
                        name: "",
                        assetClass: "US Equity",
                        marketValue: "10000",
                        shares: "",
                        costBasisUsd: "",
                        acquiredAt: new Date().toISOString().slice(0, 10),
                        expenseRatioBps: "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-rule bg-linen/50 px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-linen"
                >
                  <Plus className="h-3 w-3 text-accent" />
                  <span>Add Holding</span>
                </button>
              </div>
            </div>

            {showCsv && (
              <div className="rounded-xl border border-rule bg-linen/30 p-3 space-y-2">
                <p className="text-[11px] text-muted-ink">
                  Paste CSV lines:{" "}
                  <code className="font-mono text-ink">
                    SYMBOL, Name, Asset Class, ValueUSD, Shares, CostBasisUSD, AcquiredYYYY-MM-DD
                  </code>
                </p>
                <textarea
                  rows={4}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={"VTI, Vanguard Total Stock ETF, US Equity, 120000, 420, 95000, 2024-01-10\nNVDA, NVIDIA Corp, Single Stock, 45000, 350, 32000, 2025-05-01"}
                  className="w-full rounded-lg border border-rule bg-paper p-2 font-mono text-[11px] text-ink"
                />
                <button
                  type="button"
                  onClick={handleImportCsv}
                  className="rounded-lg bg-accent px-3 py-1 text-[11px] font-medium text-accent-fg"
                >
                  Import Rows
                </button>
              </div>
            )}

            <div className="space-y-2">
              {holdings.map((h, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-rule/80 bg-linen/20 p-2"
                >
                  <input
                    type="text"
                    placeholder="SYM"
                    value={h.symbol}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, symbol: e.target.value.toUpperCase() } : row
                        )
                      )
                    }
                    className="col-span-2 rounded border border-rule bg-paper px-2 py-1 font-mono font-semibold text-ink"
                  />
                  <select
                    value={h.assetClass}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, assetClass: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-2 rounded border border-rule bg-paper px-1.5 py-1 text-[11px] text-ink"
                  >
                    {ASSET_CLASSES.map((ac) => (
                      <option key={ac} value={ac}>
                        {ac}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Value $"
                    title="Current Market Value ($)"
                    value={h.marketValue}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, marketValue: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-2 rounded border border-rule bg-paper px-2 py-1 font-mono text-ink tabular-nums"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="Shares"
                    title="Unit/Share Count (for Live Mark-to-Market)"
                    value={h.shares}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, shares: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-2 rounded border border-rule bg-paper px-2 py-1 font-mono text-ink tabular-nums"
                  />
                  <input
                    type="number"
                    placeholder="Basis $"
                    title="Total Cost Basis ($)"
                    value={h.costBasisUsd}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, costBasisUsd: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-2 rounded border border-rule bg-paper px-2 py-1 font-mono text-ink tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="YYYY-MM-DD"
                    title="Acquisition Date (STCG vs LTCG)"
                    value={h.acquiredAt}
                    onChange={(e) =>
                      setHoldings((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, acquiredAt: e.target.value } : row
                        )
                      )
                    }
                    className="col-span-1 rounded border border-rule bg-paper px-1.5 py-1 font-mono text-[10px] text-ink"
                  />
                  <button
                    type="button"
                    aria-label="Remove holding"
                    onClick={() => setHoldings((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center text-muted-ink hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 4. Guardrails & Layer 9 Tax Rates */}
          <div className="space-y-2">
            <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted-ink">
              Mandate Guardrails &amp; Tax Rates (Layer 9)
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { label: "Min Runway (mo)", val: minRunway, set: setMinRunway },
                { label: "Max Single Stock (%)", val: maxSingleStock, set: setMaxSingleStock },
                { label: "Max Commodities (%)", val: maxCommodities, set: setMaxCommodities },
                { label: "Max Crypto (%)", val: maxCrypto, set: setMaxCrypto },
                { label: "STCG Tax Rate (%)", val: stcgPct, set: setStcgPct },
                { label: "LTCG Tax Rate (%)", val: ltcgPct, set: setLtcgPct },
              ].map((f) => (
                <label key={f.label} className="space-y-1">
                  <span className="text-[11px] text-muted-ink">{f.label}</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-ink tabular-nums"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-ink">Hard Exclusions (comma-separated)</span>
                <input
                  type="text"
                  value={exclusionsText}
                  onChange={(e) => setExclusionsText(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-ink">Proactive Review Trigger</span>
                <input
                  type="text"
                  value={nextReviewTrigger}
                  onChange={(e) => setNextReviewTrigger(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 text-ink"
                />
              </label>
            </div>
            {mode === "create" && (
              <label className="block space-y-1 pt-1">
                <span className="text-[11px] text-muted-ink">
                  Goals &amp; Upcoming Obligations (optional)
                </span>
                <textarea
                  rows={2}
                  value={goalsSummary}
                  onChange={(e) => setGoalsSummary(e.target.value)}
                  placeholder="e.g. Preserve $80,000 home downpayment over next 18 months; compound long-term equity sleeve."
                  className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 text-ink"
                />
              </label>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-3">
            <div>
              {mode === "edit" && p && role !== "VIEWER" && (
                confirmDelete ? (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                      Delete {p.displayName}?
                    </span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteInvestor()}
                      className="rounded-lg bg-rose-700 px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {deleting ? "Deleting…" : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-rule px-2 py-1 text-[11px] text-muted-ink hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/8 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Delete Profile</span>
                  </button>
                )
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-rule px-3.5 py-1.5 font-medium text-muted-ink hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || role === "VIEWER"}
                className="rounded-xl bg-accent px-4 py-1.5 font-medium text-accent-fg hover:opacity-90 disabled:opacity-50"
              >
                {saving
                  ? "Saving…"
                  : mode === "create"
                    ? "Create Investor Workspace"
                    : "Save Portfolio Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
