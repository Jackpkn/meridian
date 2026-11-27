import type { InvestorProfile } from "../domain/investor";
import type { ResearchDecision } from "../domain/knowledge-loop";
import type { MarketMoveWindow } from "../domain/market";
import { LookThroughExposureService } from "./lookthrough-exposure.service";
import { SuitabilityService } from "./suitability.service";

export type MonitorSeverity = "high" | "medium" | "info";
export type MonitorCategory =
  | "concentration"
  | "trigger_breach"
  | "liquidity"
  | "cash_opportunity"
  | "thesis_check";

export interface MonitorAlert {
  alertId: string;
  investorId: string;
  investorName: string;
  severity: MonitorSeverity;
  category: MonitorCategory;
  symbol?: string;
  title: string;
  summary: string;
  suggestedPrompt: string;
  detectedAt: string;
}

export interface LiveTickerQuoteSummary {
  symbol: string;
  resolvedSymbol: string;
  provider: string;
  endClose: number;
  returnPct: number;
  peakToTroughPct: number;
  windowStart: string;
  windowEnd: string;
}

/**
 * Threshold-Only Proactive Opportunity & Risk Monitor (Pure Domain, Zero I/O):
 * Surfaces ONLY material portfolio breaches, trigger activations, excess idle cash drag,
 * or open-thesis review milestones — never spams on routine daily price ticks.
 */
export class OpportunityMonitorService {
  constructor(
    private readonly suitability = new SuitabilityService(),
    private readonly lookThrough = new LookThroughExposureService()
  ) {}

  scanInvestor(params: {
    profile: InvestorProfile;
    liveWindows?: Record<string, MarketMoveWindow>;
    openDecisions?: ResearchDecision[];
  }): MonitorAlert[] {
    const { profile, liveWindows = {}, openDecisions = [] } = params;
    const cashFlow = this.suitability.computeCashFlow(profile);
    const lt = this.lookThrough.analyze(profile, cashFlow);
    const alerts: MonitorAlert[] = [];
    const now = new Date().toISOString();

    // 1. Hidden ETF Look-Through Cap Breaches & Sector Clusters
    for (const iss of lt.issuerExposures) {
      if (iss.breachesSingleStockCap) {
        alerts.push({
          alertId: `mon_lt_${profile.investorId}_${iss.symbol}`,
          investorId: profile.investorId,
          investorName: profile.displayName,
          severity: "high",
          category: "concentration",
          symbol: iss.symbol,
          title: `Hidden Look-Through Breach: ${iss.symbol} at ${iss.totalWeightPct}%`,
          summary: `${profile.displayName}'s combined direct + ETF exposure to ${iss.symbol} (${iss.sources.join(" + ")}) exceeds the ${profile.constraints.maxSingleStockPct}% single-stock cap.`,
          suggestedPrompt: `Run an ETF look-through and 5-gate concentration check on ${iss.symbol} for ${profile.displayName}, including risk contribution and trim/hedge options.`,
          detectedAt: now,
        });
      }
    }

    // 2. Emergency Cash Runway Compression
    const minRunway = profile.constraints.minEmergencyRunwayMonths;
    if (cashFlow.emergencyRunwayMonths < minRunway) {
      alerts.push({
        alertId: `mon_runway_${profile.investorId}`,
        investorId: profile.investorId,
        investorName: profile.displayName,
        severity: "high",
        category: "liquidity",
        title: `Emergency Runway Below Floor (${cashFlow.emergencyRunwayMonths} mo < ${minRunway} mo)`,
        summary: `Liquid reserves ($${profile.portfolio.liquidCash.toLocaleString("en-US")}) fall below the required ${minRunway}-month safety buffer.`,
        suggestedPrompt: `Review ${profile.displayName}'s liquidity runway and propose a conservative plan to restore the ${minRunway}-month emergency floor.`,
        detectedAt: now,
      });
    }

    // 3. Excess Idle Cash Opportunity (only when surplus cash above floor exceeds 6 months & $50k)
    const minCashFloor = cashFlow.essentialMonthlyOutflows * minRunway;
    const excessCash = profile.portfolio.liquidCash - minCashFloor;
    const excessMonths = excessCash / Math.max(1, cashFlow.essentialMonthlyOutflows);
    if (excessCash >= 50000 && excessMonths >= 6) {
      alerts.push({
        alertId: `mon_cash_${profile.investorId}`,
        investorId: profile.investorId,
        investorName: profile.displayName,
        severity: "info",
        category: "cash_opportunity",
        symbol: "SGOV",
        title: `Deployable Cash Above Floor ($${Math.round(excessCash).toLocaleString("en-US")})`,
        summary: `${profile.displayName} holds ${cashFlow.emergencyRunwayMonths} months of cash (${excessMonths.toFixed(1)} mo above the ${minRunway}-mo floor). Review yield optimization or staged allocation.`,
        suggestedPrompt: `Evaluate deploying part of ${profile.displayName}'s $${Math.round(excessCash).toLocaleString("en-US")} excess cash above the emergency floor using the 5-gate decision and position sizing engine.`,
        detectedAt: now,
      });
    }

    // 4. Material Live Drawdown / Review Trigger Activations (Threshold-Gated, Zero Tick Spam)
    const isConservative = /conserv|preserv/i.test(profile.riskProfile);
    // Only extract percentage from move/drop trigger clauses (never weight-cap percentages like "25% weight")
    const moveTriggerMatch = profile.nextReviewTrigger.match(
      /(?:drops?|falls?|moves?)\s*(?:>|by|more\s+than)?\s*(\d+(?:\.\d+)?)\s*%/i
    );
    const customDropThreshold = moveTriggerMatch
      ? Number(moveTriggerMatch[1])
      : isConservative
        ? 6
        : 10;

    for (const h of profile.portfolio.holdings) {
      const sym = h.symbol.toUpperCase();
      if (sym === "CASH" || sym === "SGOV") continue;
      const win = liveWindows[sym];
      if (!win) continue;

      const dropThreshold = /commod|gold|precious/i.test(h.assetClass)
        ? Math.min(customDropThreshold, 6)
        : /crypto|digital/i.test(h.assetClass)
          ? 14
          : /single/i.test(h.assetClass)
            ? 10
            : Math.min(Math.max(customDropThreshold, 7), 10);

      if (win.returnPct <= -dropThreshold || win.peakToTroughPct <= -(dropThreshold * 1.4)) {
        alerts.push({
          alertId: `mon_drop_${profile.investorId}_${sym}`,
          investorId: profile.investorId,
          investorName: profile.displayName,
          severity: "high",
          category: "trigger_breach",
          symbol: sym,
          title: `Review Trigger Activated: ${sym} ${win.returnPct.toFixed(2)}% (Peak→Trough ${win.peakToTroughPct.toFixed(1)}%)`,
          summary: `${sym} (${h.weightPct}% sleeve, $${h.marketValue.toLocaleString("en-US")}) crossed the -${dropThreshold}% threshold over ${win.windowStart} to ${win.windowEnd}.`,
          suggestedPrompt: `Why did ${sym} fall ${win.returnPct.toFixed(2)}% recently? Verify macro drivers, unexplained residual, impact on ${profile.displayName}, and run the 5-gate decision check.`,
          detectedAt: now,
        });
      }
    }

    // 5. Open Knowledge-Loop Theses Reaching Review Horizon or Material Divergence
    for (const dec of openDecisions) {
      if (dec.outcomeStatus !== "open") continue;
      const ageDays = (Date.now() - Date.parse(dec.createdAt)) / (24 * 3600 * 1000);
      const win = liveWindows[dec.symbol.toUpperCase()];
      const movePct = win
        ? Number((((win.endClose - dec.entryPrice) / Math.max(1e-9, dec.entryPrice)) * 100).toFixed(1))
        : null;
      if (ageDays >= dec.horizonDays || (movePct !== null && Math.abs(movePct) >= 8)) {
        alerts.push({
          alertId: `mon_thesis_${dec.decisionId}`,
          investorId: profile.investorId,
          investorName: profile.displayName,
          severity: "medium",
          category: "thesis_check",
          symbol: dec.symbol,
          title: `Thesis Review Due: ${dec.symbol} (${dec.action})`,
          summary: `Logged thesis ("${dec.thesis.slice(0, 90)}") ${movePct !== null ? `moved ${movePct >= 0 ? "+" : ""}${movePct}% since entry` : "reached its review horizon"}. Check invalidation condition: ${dec.invalidationCondition}.`,
          suggestedPrompt: `Evaluate my open ${dec.symbol} thesis against current live prices and check whether invalidation trigger ("${dec.invalidationCondition}") has been tripped.`,
          detectedAt: now,
        });
      }
    }

    const order: Record<MonitorSeverity, number> = { high: 0, medium: 1, info: 2 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
  }
}
