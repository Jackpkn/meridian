import type { PaperExecutionSpec } from "../domain/conversation";
import type { Holding, InvestorProfile } from "../domain/investor";

export interface PaperExecutionResult {
  executed: boolean;
  kind: PaperExecutionSpec["kind"];
  updatedProfile: InvestorProfile;
  summary: string;
  beforeSnapshot: {
    totalValue: number;
    liquidCash: number;
    nextReviewTrigger: string;
    holdings: Array<{ symbol: string; marketValue: number; weightPct: number }>;
  };
  afterSnapshot: {
    totalValue: number;
    liquidCash: number;
    nextReviewTrigger: string;
    holdings: Array<{ symbol: string; marketValue: number; weightPct: number }>;
  };
  warnings: string[];
}

function inferAssetClass(symbol: string, explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const s = symbol.toUpperCase();
  if (s === "CASH") return "Cash";
  if (["SGOV", "SHV", "BIL", "VTEB", "AGG", "BND", "TLT"].includes(s)) return "Fixed Income";
  if (["SCHP", "TIP", "VTIP"].includes(s)) return "Inflation-Linked";
  if (["GLD", "IAU", "SLV", "GDX"].includes(s)) return "Commodities";
  if (["BTC", "ETH", "SOL"].includes(s)) return "Digital Assets";
  if (["SPY", "VOO", "VTI", "QQQ", "QQQM", "SCHD", "SMH", "SOXX", "IVV"].includes(s)) {
    return "US Equity";
  }
  return "Single Stock";
}

function snapshotOf(profile: InvestorProfile) {
  return {
    totalValue: profile.portfolio.totalValue,
    liquidCash: profile.portfolio.liquidCash,
    nextReviewTrigger: profile.nextReviewTrigger,
    holdings: profile.portfolio.holdings.map((h) => ({
      symbol: h.symbol,
      marketValue: h.marketValue,
      weightPct: h.weightPct,
    })),
  };
}

/**
 * Normalizes holdings, cash balance, total portfolio value, and weights consistently.
 */
export function recalculatePortfolioWeights(profile: InvestorProfile): InvestorProfile {
  const holdings: Holding[] = profile.portfolio.holdings
    .filter((h) => h.marketValue > 0.01 || h.symbol.toUpperCase() === "CASH")
    .map((h) => ({
      ...h,
      symbol: h.symbol.toUpperCase(),
      marketValue: Number(Math.max(0, h.marketValue).toFixed(2)),
    }));

  // Ensure CASH holding stays in sync with portfolio.liquidCash
  const cashIdx = holdings.findIndex((h) => h.symbol === "CASH");
  let liquidCash = Number(Math.max(0, profile.portfolio.liquidCash).toFixed(2));
  if (cashIdx >= 0) {
    liquidCash = holdings[cashIdx].marketValue;
  } else if (liquidCash > 0) {
    holdings.push({
      symbol: "CASH",
      name: "Cash Reserve",
      assetClass: "Cash",
      marketValue: liquidCash,
      weightPct: 0,
    });
  }

  const totalValue = Number(
    holdings.reduce((sum, h) => sum + h.marketValue, 0).toFixed(2)
  );
  const denom = Math.max(1, totalValue);

  const normalizedHoldings = holdings.map((h) => ({
    ...h,
    weightPct: Number(((h.marketValue / denom) * 100).toFixed(1)),
  }));

  return {
    ...profile,
    asOf: new Date().toISOString().slice(0, 10),
    portfolio: {
      totalValue,
      liquidCash,
      holdings: normalizedHoldings,
    },
  };
}

/**
 * Pure Domain Paper-Ledger Execution Engine (zero I/O):
 * Deterministically mutates an investor's paper portfolio, cash reserve, review trigger,
 * or risk constraints ONLY after explicit human approval, while maintaining exact
 * share/cost-basis proportionality and 30-day wash-sale loss tracking.
 */
export class PaperExecutionService {
  applyExecution(
    profile: InvestorProfile,
    spec: PaperExecutionSpec
  ): PaperExecutionResult {
    const beforeSnapshot = snapshotOf(profile);
    const warnings: string[] = [];

    if (spec.kind === "advisory_only") {
      return {
        executed: false,
        kind: spec.kind,
        updatedProfile: profile,
        summary: "Advisory preview approved (no portfolio state change requested).",
        beforeSnapshot,
        afterSnapshot: beforeSnapshot,
        warnings,
      };
    }

    const next: InvestorProfile = structuredClone(profile);
    const today = new Date().toISOString().slice(0, 10);

    if (spec.kind === "update_trigger") {
      const nextTrigger = spec.newReviewTrigger?.trim();
      if (!nextTrigger) {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: "No new review trigger provided.",
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: ["Missing newReviewTrigger field."],
        };
      }
      next.nextReviewTrigger = nextTrigger;
      next.asOf = today;
      return {
        executed: true,
        kind: spec.kind,
        updatedProfile: next,
        summary: `Updated review trigger to: "${nextTrigger}".`,
        beforeSnapshot,
        afterSnapshot: snapshotOf(next),
        warnings,
      };
    }

    if (spec.kind === "update_constraints" && spec.constraintPatch) {
      next.constraints = {
        ...next.constraints,
        ...spec.constraintPatch,
      };
      next.asOf = today;
      return {
        executed: true,
        kind: spec.kind,
        updatedProfile: next,
        summary: "Updated investor mandate constraints on paper profile.",
        beforeSnapshot,
        afterSnapshot: snapshotOf(next),
        warnings,
      };
    }

    const amount = Number(spec.amountUsd ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        executed: false,
        kind: spec.kind,
        updatedProfile: profile,
        summary: "Skipped paper execution because amountUsd was missing or non-positive.",
        beforeSnapshot,
        afterSnapshot: beforeSnapshot,
        warnings: ["amountUsd must be > 0 for trade/rebalance execution."],
      };
    }

    const adjustHolding = (
      symbol: string,
      deltaUsd: number,
      meta?: { name?: string; assetClass?: string }
    ): { ok: boolean; error?: string; realizedLossUsd?: number } => {
      const sym = symbol.toUpperCase();
      let idx = next.portfolio.holdings.findIndex((h) => h.symbol.toUpperCase() === sym);

      if (deltaUsd < 0) {
        const sellAmt = Math.abs(deltaUsd);
        if (idx < 0 || next.portfolio.holdings[idx].marketValue + 0.01 < sellAmt) {
          const avail = idx >= 0 ? next.portfolio.holdings[idx].marketValue : 0;
          return {
            ok: false,
            error: `Insufficient ${sym} balance ($${avail.toLocaleString("en-US")} available vs $${sellAmt.toLocaleString("en-US")} requested).`,
          };
        }
        const h = next.portfolio.holdings[idx];
        const prevVal = Math.max(1e-9, h.marketValue);
        const fractionSold = Math.min(1, sellAmt / prevVal);
        let realizedLossUsd = 0;

        if (typeof h.costBasisUsd === "number") {
          const soldBasis = h.costBasisUsd * fractionSold;
          if (sellAmt < soldBasis) {
            realizedLossUsd = Number((soldBasis - sellAmt).toFixed(2));
          }
          h.costBasisUsd = Number(Math.max(0, h.costBasisUsd - soldBasis).toFixed(2));
        }
        if (typeof h.shares === "number") {
          h.shares = Number(Math.max(0, h.shares * (1 - fractionSold)).toFixed(6));
        }
        h.marketValue = Number(Math.max(0, h.marketValue - sellAmt).toFixed(2));
        if (sym === "CASH") {
          next.portfolio.liquidCash = h.marketValue;
        }
        return { ok: true, realizedLossUsd };
      }

      // Positive delta (buy / credit)
      if (idx < 0) {
        next.portfolio.holdings.push({
          symbol: sym,
          name: meta?.name?.trim() || (sym === "CASH" ? "Cash Reserve" : sym),
          assetClass: inferAssetClass(sym, meta?.assetClass),
          marketValue: Number(deltaUsd.toFixed(2)),
          weightPct: 0,
          ...(sym !== "CASH"
            ? { costBasisUsd: Number(deltaUsd.toFixed(2)), acquiredAt: today }
            : {}),
        });
        idx = next.portfolio.holdings.length - 1;
      } else {
        const h = next.portfolio.holdings[idx];
        const prevVal = h.marketValue;
        if (typeof h.shares === "number" && prevVal > 0 && h.shares > 0) {
          const impliedPrice = prevVal / h.shares;
          h.shares = Number((h.shares + deltaUsd / impliedPrice).toFixed(6));
        }
        if (typeof h.costBasisUsd === "number") {
          h.costBasisUsd = Number((h.costBasisUsd + deltaUsd).toFixed(2));
        }
        h.marketValue = Number((h.marketValue + deltaUsd).toFixed(2));
      }

      if (sym === "CASH") {
        next.portfolio.liquidCash = next.portfolio.holdings[idx].marketValue;
      }
      return { ok: true };
    };

    const recordWashLossIfNeeded = (symbol: string, lossUsd?: number) => {
      if (!lossUsd || lossUsd <= 0 || symbol.toUpperCase() === "CASH") return;
      if (!next.taxProfile) {
        next.taxProfile = {
          filingJurisdiction: next.jurisdiction || "US",
          shortTermCapGainsPct: 32,
          longTermCapGainsPct: 15,
          recentLossSales: [],
        };
      }
      next.taxProfile.recentLossSales.push({
        symbol: symbol.toUpperCase(),
        soldAt: today,
        lossUsd,
      });
    };

    if (spec.kind === "buy") {
      const target = (spec.toSymbol || spec.symbol || "").toUpperCase();
      if (!target || target === "CASH") {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: "Invalid buy target symbol.",
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: ["Buy requires a non-CASH target symbol."],
        };
      }
      const debit = adjustHolding("CASH", -amount);
      if (!debit.ok) {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: `Paper buy blocked: ${debit.error}`,
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: [debit.error ?? "Insufficient cash"],
        };
      }
      adjustHolding(target, amount, { name: spec.name, assetClass: spec.assetClass });
      const recalculated = recalculatePortfolioWeights(next);
      return {
        executed: true,
        kind: spec.kind,
        updatedProfile: recalculated,
        summary: `Paper-executed BUY $${amount.toLocaleString("en-US")} ${target} funded from CASH (new cash: $${recalculated.portfolio.liquidCash.toLocaleString("en-US")}).`,
        beforeSnapshot,
        afterSnapshot: snapshotOf(recalculated),
        warnings,
      };
    }

    if (spec.kind === "sell") {
      const source = (spec.fromSymbol || spec.symbol || "").toUpperCase();
      if (!source || source === "CASH") {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: "Invalid sell source symbol.",
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: ["Sell requires a non-CASH source symbol."],
        };
      }
      const debit = adjustHolding(source, -amount);
      if (!debit.ok) {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: `Paper sell blocked: ${debit.error}`,
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: [debit.error ?? "Insufficient position"],
        };
      }
      recordWashLossIfNeeded(source, debit.realizedLossUsd);
      adjustHolding("CASH", amount);
      const recalculated = recalculatePortfolioWeights(next);
      return {
        executed: true,
        kind: spec.kind,
        updatedProfile: recalculated,
        summary: `Paper-executed SELL $${amount.toLocaleString("en-US")} ${source} to CASH (new cash: $${recalculated.portfolio.liquidCash.toLocaleString("en-US")}).`,
        beforeSnapshot,
        afterSnapshot: snapshotOf(recalculated),
        warnings,
      };
    }

    if (spec.kind === "rebalance") {
      const fromSym = (spec.fromSymbol || "").toUpperCase();
      const toSym = (spec.toSymbol || spec.symbol || "").toUpperCase();
      if (!fromSym || !toSym || fromSym === toSym) {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: "Rebalance requires distinct fromSymbol and toSymbol.",
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: ["Missing or identical fromSymbol/toSymbol."],
        };
      }
      const debit = adjustHolding(fromSym, -amount);
      if (!debit.ok) {
        return {
          executed: false,
          kind: spec.kind,
          updatedProfile: profile,
          summary: `Paper rebalance blocked: ${debit.error}`,
          beforeSnapshot,
          afterSnapshot: beforeSnapshot,
          warnings: [debit.error ?? "Insufficient source balance"],
        };
      }
      recordWashLossIfNeeded(fromSym, debit.realizedLossUsd);
      adjustHolding(toSym, amount, { name: spec.name, assetClass: spec.assetClass });
      const recalculated = recalculatePortfolioWeights(next);
      return {
        executed: true,
        kind: spec.kind,
        updatedProfile: recalculated,
        summary: `Paper-executed REBALANCE $${amount.toLocaleString("en-US")} ${fromSym} → ${toSym} (liquid cash: $${recalculated.portfolio.liquidCash.toLocaleString("en-US")}).`,
        beforeSnapshot,
        afterSnapshot: snapshotOf(recalculated),
        warnings,
      };
    }

    return {
      executed: false,
      kind: spec.kind,
      updatedProfile: profile,
      summary: "No paper mutation applied.",
      beforeSnapshot,
      afterSnapshot: beforeSnapshot,
      warnings,
    };
  }
}
