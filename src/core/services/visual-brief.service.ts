import type { InvestorContext } from "../domain/investor";
import type {
  AssistantVisualBrief,
  AttributionBarItem,
  AttributionWaterfallVisual,
  CausalChainVisual,
  CausalDriverNode,
  DecisionGatesVisual,
  GuardrailMetric,
  PortfolioGuardrailsVisual,
  PriceCatalystMarker,
  PriceSparklineVisual,
} from "../domain/visuals";
import type {
  DecisionGate,
  OpportunityCostAlternative,
  PositionSizingPlan,
  TaxAndCostImpact,
} from "../domain/decision";

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function toNum(val: unknown, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function extractIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Pure Domain Service (zero I/O, zero hardcoding):
 * Builds structured, verifiable visual briefs strictly from the real tool outputs
 * executed during the current turn and the investor's live structured profile.
 */
export class VisualBriefService {
  buildGuardrailMetrics(context: InvestorContext): GuardrailMetric[] {
    const { profile, cashFlow } = context;
    const { constraints, portfolio } = profile;
    const metrics: GuardrailMetric[] = [];

    // 1. Emergency Cash Runway (minimum guardrail)
    const minRunway = constraints.minEmergencyRunwayMonths;
    const runway = cashFlow.emergencyRunwayMonths;
    const runwayStatus: GuardrailMetric["status"] =
      runway < minRunway
        ? "breach"
        : runway < minRunway * 1.15
          ? "near"
          : "ok";
    metrics.push({
      id: "runway",
      label: "Emergency Runway",
      currentValue: Number(runway.toFixed(1)),
      limitValue: minRunway,
      unit: "months",
      direction: "min",
      status: runwayStatus,
      detail: `${runway.toFixed(1)} mo vs ${minRunway} mo floor`,
    });

    // 2. Max Single-Stock Concentration
    const singleStocks = portfolio.holdings.filter((h) =>
      /single\s*stock|individual/i.test(h.assetClass)
    );
    const largestStock = singleStocks.sort((a, b) => b.weightPct - a.weightPct)[0];
    const maxStockWeight = largestStock ? largestStock.weightPct : 0;
    const stockCap = constraints.maxSingleStockPct;
    metrics.push({
      id: "single_stock",
      label: largestStock
        ? `Single Stock (${largestStock.symbol})`
        : "Single Stock Cap",
      currentValue: Number(maxStockWeight.toFixed(1)),
      limitValue: stockCap,
      unit: "pct",
      direction: "max",
      status:
        maxStockWeight > stockCap
          ? "breach"
          : maxStockWeight >= stockCap * 0.9
            ? "near"
            : "ok",
      detail: `${maxStockWeight.toFixed(1)}% / ${stockCap}% cap`,
    });

    // 3. Commodities Allocation
    const commoditiesWeight = portfolio.holdings
      .filter((h) => /commodit|gold|precious/i.test(h.assetClass))
      .reduce((sum, h) => sum + h.weightPct, 0);
    const commCap = constraints.maxCommoditiesPct;
    metrics.push({
      id: "commodities",
      label: "Commodities Sleeve",
      currentValue: Number(commoditiesWeight.toFixed(1)),
      limitValue: commCap,
      unit: "pct",
      direction: "max",
      status:
        commoditiesWeight > commCap
          ? "breach"
          : commoditiesWeight >= commCap * 0.85
            ? "near"
            : "ok",
      detail: `${commoditiesWeight.toFixed(1)}% / ${commCap}% cap`,
    });

    // 4. Crypto / Digital Assets Allocation
    const cryptoWeight = portfolio.holdings
      .filter((h) => /crypto|digital/i.test(h.assetClass))
      .reduce((sum, h) => sum + h.weightPct, 0);
    const cryptoCap = constraints.maxCryptoPct;
    const cryptoExcluded =
      cryptoCap === 0 ||
      constraints.exclusions.some((e) => /crypto|bitcoin|digital/i.test(e));
    metrics.push({
      id: "crypto",
      label: "Digital Assets",
      currentValue: Number(cryptoWeight.toFixed(1)),
      limitValue: cryptoCap,
      unit: "pct",
      direction: "max",
      status: cryptoExcluded
        ? cryptoWeight > 0
          ? "breach"
          : "excluded"
        : cryptoWeight > cryptoCap
          ? "breach"
          : cryptoWeight >= cryptoCap * 0.85
            ? "near"
            : "ok",
      detail: cryptoExcluded
        ? "Excluded (0% cap)"
        : `${cryptoWeight.toFixed(1)}% / ${cryptoCap}% cap`,
    });

    return metrics;
  }

  extract(params: {
    investorContext: InvestorContext;
    toolOutputs: Array<{ toolName: string; output: unknown }>;
  }): AssistantVisualBrief | undefined {
    const { investorContext, toolOutputs } = params;
    if (toolOutputs.length === 0) return undefined;

    const catalysts = this.extractCatalysts(toolOutputs);
    const priceChart = this.extractPriceChart(toolOutputs, catalysts);
    const attributionChart = this.extractAttributionChart(toolOutputs);
    const causalChain = this.extractCausalChain(toolOutputs);
    const portfolioGuardrails = this.extractPortfolioGuardrails(
      investorContext,
      toolOutputs
    );
    const decisionGates = this.extractDecisionGates(toolOutputs);

    if (
      !priceChart &&
      !attributionChart &&
      !causalChain &&
      !portfolioGuardrails &&
      !decisionGates
    ) {
      return undefined;
    }

    return {
      ...(priceChart ? { priceChart } : {}),
      ...(attributionChart ? { attributionChart } : {}),
      ...(causalChain ? { causalChain } : {}),
      ...(portfolioGuardrails ? { portfolioGuardrails } : {}),
      ...(decisionGates ? { decisionGates } : {}),
    };
  }

  private extractDecisionGates(
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): DecisionGatesVisual | undefined {
    for (let i = toolOutputs.length - 1; i >= 0; i--) {
      const { toolName, output } = toolOutputs[i];
      if (toolName !== "score_investment_decision") continue;
      const obj = asRecord(output);
      if (!obj || !Array.isArray(obj.gates) || !obj.positionSizing) continue;
      const decision = obj.finalDecision;
      if (
        decision !== "Consider" &&
        decision !== "Hold / Monitor" &&
        decision !== "No Action" &&
        decision !== "Avoid"
      ) {
        continue;
      }
      return {
        symbol: String(obj.symbol || "ASSET"),
        finalDecision: decision,
        compositeResearchScore: toNum(obj.compositeResearchScore),
        overrideReason:
          typeof obj.overrideReason === "string" ? obj.overrideReason : null,
        gates: obj.gates as DecisionGate[],
        positionSizing: obj.positionSizing as PositionSizingPlan,
        ...(obj.taxAndCostImpact
          ? { taxAndCostImpact: obj.taxAndCostImpact as TaxAndCostImpact }
          : {}),
        ...(Array.isArray(obj.opportunityCostAlternatives)
          ? {
              opportunityCostAlternatives:
                obj.opportunityCostAlternatives as OpportunityCostAlternative[],
            }
          : {}),
        ...(typeof obj.preferredAlternativeSummary === "string"
          ? { preferredAlternativeSummary: obj.preferredAlternativeSummary }
          : {}),
      };
    }
    return undefined;
  }

  private extractCatalysts(
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): PriceCatalystMarker[] {
    const markers: PriceCatalystMarker[] = [];
    const seen = new Set<string>();

    for (const { toolName, output } of toolOutputs) {
      if (toolName !== "fetch_primary_evidence") continue;
      const obj = asRecord(output);
      const lineages = Array.isArray(obj?.lineages) ? obj.lineages : [];
      const scoredLineages = lineages
        .map((raw) => asRecord(raw))
        .filter((l): l is Record<string, unknown> => Boolean(l))
        .sort((a, b) => toNum(b.bm25Score, 0) - toNum(a.bm25Score, 0));

      for (const l of scoredLineages) {
        const auth = l.authority;
        if (auth !== "primary_official" && auth !== "reputable_secondary") {
          continue;
        }
        // Filter out unrelated official releases (e.g. consumer leasing notices pinned onto a Gold chart)
        if (typeof l.bm25Score === "number" && l.bm25Score <= 0) {
          continue;
        }
        const date = extractIsoDate(l.publishedAt);
        const title = typeof l.title === "string" ? l.title.trim() : "";
        const url = typeof l.canonicalUrl === "string" ? l.canonicalUrl : "";
        if (!date || !title || !url) continue;
        const key = `${date}:${title.slice(0, 32)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        markers.push({
          date,
          title,
          authority: auth,
          temporalRelation:
            typeof l.temporalRelation === "string"
              ? l.temporalRelation
              : "undated",
          url,
        });
      }
    }

    return markers;
  }

  private extractPriceChart(
    toolOutputs: Array<{ toolName: string; output: unknown }>,
    catalysts: PriceCatalystMarker[]
  ): PriceSparklineVisual | undefined {
    // Prefer the first market price window fetched with at least 4 daily bars
    for (const { toolName, output } of toolOutputs) {
      if (toolName !== "fetch_market_price_window") continue;
      const obj = asRecord(output);
      if (!obj) continue;
      const rawBars = Array.isArray(obj.recentBars) ? obj.recentBars : [];
      const points = rawBars
        .map((b) => asRecord(b))
        .filter((b): b is Record<string, unknown> => Boolean(b))
        .map((b) => ({
          date: typeof b.date === "string" ? b.date : "",
          close: toNum(b.close, NaN),
        }))
        .filter((p) => Boolean(p.date) && Number.isFinite(p.close));

      if (points.length < 4) continue;

      const firstDate = points[0].date;
      const lastDate = points[points.length - 1].date;
      const matchedCatalysts = catalysts
        .filter((c) => c.date >= firstDate && c.date <= lastDate)
        .slice(0, 4);

      return {
        symbol: String(obj.resolvedSymbol || obj.requestedSymbol || "ASSET"),
        currency: String(obj.currency || "USD"),
        windowStart: String(obj.windowStart || firstDate),
        windowEnd: String(obj.windowEnd || lastDate),
        returnPct: toNum(obj.returnPct),
        peakHigh: toNum(obj.peakHigh),
        peakDate: String(obj.peakDate || firstDate),
        troughLow: toNum(obj.troughLow),
        troughDate: String(obj.troughDate || lastDate),
        peakToTroughPct: toNum(obj.peakToTroughPct),
        points,
        catalysts: matchedCatalysts,
      };
    }

    return undefined;
  }

  private extractAttributionChart(
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): AttributionWaterfallVisual | undefined {
    for (const { toolName, output } of toolOutputs) {
      if (toolName !== "run_quant_attribution") continue;
      const obj = asRecord(output);
      if (!obj || !Array.isArray(obj.factors) || obj.factors.length === 0) {
        continue;
      }

      const factorBars: AttributionBarItem[] = obj.factors
        .map((f) => asRecord(f))
        .filter((f): f is Record<string, unknown> => Boolean(f))
        .map((f) => ({
          id: String(f.factorId || f.label || "factor"),
          label: String(f.label || f.factorId || "Factor"),
          contributionPct: Number(toNum(f.explainedReturnPct).toFixed(2)),
          significant: Boolean(f.statisticallySignificant),
          isResidual: false,
          detail:
            typeof f.factorMoveOverWindow === "number"
              ? `Δ ${f.factorMoveOverWindow >= 0 ? "+" : ""}${f.factorMoveOverWindow}${f.unit === "pct_points" ? " pp" : f.unit === "percent" ? "%" : ""}`
              : undefined,
        }))
        .sort((a, b) => Math.abs(b.contributionPct) - Math.abs(a.contributionPct))
        .slice(0, 6);

      const residual = Number(toNum(obj.unexplainedResidualPct).toFixed(2));
      factorBars.push({
        id: "unexplained_residual",
        label: "Unexplained Residual",
        contributionPct: residual,
        significant: false,
        isResidual: true,
        detail: "Idiosyncratic / flow / positioning",
      });

      return {
        targetSymbol: String(obj.targetSymbol || "ASSET"),
        windowStart: String(obj.windowStart || ""),
        windowEnd: String(obj.windowEnd || ""),
        actualReturnPct: Number(toNum(obj.actualReturnPct).toFixed(2)),
        totalExplainedReturnPct: Number(
          toNum(obj.totalExplainedReturnPct).toFixed(2)
        ),
        unexplainedResidualPct: residual,
        rSquared: Number(toNum(obj.rSquared).toFixed(3)),
        bars: factorBars,
      };
    }

    return undefined;
  }

  private extractCausalChain(
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): CausalChainVisual | undefined {
    let targetSymbol = "";
    let targetWindowReturnPct = 0;
    let windowStart = "";
    let windowEnd = "";
    const drivers: CausalDriverNode[] = [];
    const multiHopPaths: Array<{ nodes: string[]; summary: string }> = [];

    for (const { toolName, output } of toolOutputs) {
      if (toolName === "discover_cross_asset_drivers") {
        const obj = asRecord(output);
        if (!obj) continue;
        targetSymbol = String(obj.targetSymbol || targetSymbol);
        targetWindowReturnPct = toNum(obj.targetWindowReturnPct);
        windowStart = String(obj.windowStart || "");
        windowEnd = String(obj.windowEnd || "");

        const collect = (arr: unknown, relationType: "direct" | "indirect") => {
          if (!Array.isArray(arr)) return;
          for (const raw of arr) {
            const s = asRecord(raw);
            if (!s) continue;
            const corr = toNum(s.sameDayCorrelation);
            const leadCorr = toNum(s.driverLeadsBy1DayCorr);
            const dominant =
              Math.abs(leadCorr) > Math.abs(corr) + 0.12 ? leadCorr : corr;
            drivers.push({
              symbol: String(s.symbol || ""),
              label: String(s.label || s.symbol || ""),
              relationType,
              windowReturnPct: Number(toNum(s.windowReturnPct).toFixed(2)),
              correlation: Number(dominant.toFixed(2)),
              statisticallySignificant: Boolean(s.statisticallySignificant),
              leadLagNote: String(s.leadLagNote || ""),
              mechanism: String(s.economicMechanism || ""),
            });
          }
        };

        collect(obj.directDrivers, "direct");
        collect(obj.indirectDrivers, "indirect");
      }

      if (toolName === "query_knowledge_graph") {
        const obj = asRecord(output);
        const paths = Array.isArray(obj?.paths) ? obj.paths : [];
        for (const raw of paths.slice(0, 3)) {
          const p = asRecord(raw);
          if (!p || !Array.isArray(p.nodes)) continue;
          const nodes = p.nodes.map(String);
          if (nodes.length >= 2) {
            multiHopPaths.push({
              nodes,
              summary:
                typeof p.summary === "string"
                  ? p.summary
                  : nodes.join(" → "),
            });
          }
        }
      }
    }

    const sortedDrivers = drivers
      .filter((d) => Boolean(d.symbol))
      .sort((a, b) => {
        if (a.statisticallySignificant !== b.statisticallySignificant) {
          return a.statisticallySignificant ? -1 : 1;
        }
        return Math.abs(b.correlation) - Math.abs(a.correlation);
      })
      .slice(0, 6);

    if (sortedDrivers.length === 0 && multiHopPaths.length === 0) {
      return undefined;
    }

    return {
      targetSymbol: targetSymbol || multiHopPaths[0]?.nodes.at(-1) || "ASSET",
      targetWindowReturnPct,
      windowStart,
      windowEnd,
      drivers: sortedDrivers,
      multiHopPaths,
    };
  }

  private extractPortfolioGuardrails(
    investorContext: InvestorContext,
    toolOutputs: Array<{ toolName: string; output: unknown }>
  ): PortfolioGuardrailsVisual | undefined {
    let impactSummary: PortfolioGuardrailsVisual["impactSummary"] = null;
    let portfolioTouched = false;

    for (const { toolName, output } of toolOutputs) {
      if (
        toolName === "investor_financial_picture" ||
        toolName === "score_investment_decision" ||
        toolName === "fetch_market_price_window" ||
        toolName === "run_quant_attribution"
      ) {
        portfolioTouched = true;
      }

      if (toolName === "investor_financial_picture") {
        const obj = asRecord(output);
        if (obj && typeof obj.totalDollarImpactUsd === "number") {
          impactSummary = {
            symbol: String(obj.symbol || ""),
            movePct: toNum(obj.movePct),
            dollarImpactUsd: toNum(obj.totalDollarImpactUsd),
            portfolioImpactPct: toNum(obj.totalPortfolioImpactPct),
            dipBuyHeadroomUsd: toNum(obj.dipBuyHeadroomUsd),
          };
        }
      }
    }

    if (!portfolioTouched) return undefined;

    return {
      investorName: investorContext.profile.displayName,
      impactSummary,
      metrics: this.buildGuardrailMetrics(investorContext),
    };
  }
}
