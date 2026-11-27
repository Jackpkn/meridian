"use client";

import React from "react";
import type { AssistantVisualBrief } from "@/core/domain/visuals";
import { cn } from "@/lib/cn";
import { AttributionChartCard } from "./attribution-chart-card";
import { CausalChainDrawer } from "./causal-chain-drawer";
import { DecisionGatesCard } from "./decision-gates-card";
import { PortfolioGuardrailsCard } from "./guardrails-card";
import { PriceSparklineCard } from "./price-sparkline-card";

interface VisualBriefPanelProps {
  visuals: AssistantVisualBrief;
}

export function VisualBriefPanel({ visuals }: VisualBriefPanelProps) {
  const hasPrice = Boolean(visuals.priceChart);
  const hasAttribution = Boolean(visuals.attributionChart);

  if (
    !hasPrice &&
    !hasAttribution &&
    !visuals.portfolioGuardrails &&
    !visuals.causalChain &&
    !visuals.decisionGates
  ) {
    return null;
  }

  return (
    <div className="space-y-2">
      {visuals.decisionGates && <DecisionGatesCard data={visuals.decisionGates} />}

      {(hasPrice || hasAttribution) && (
        <div
          className={cn(
            "grid grid-cols-1 gap-2.5",
            hasPrice && hasAttribution && "md:grid-cols-2"
          )}
        >
          {visuals.priceChart && <PriceSparklineCard data={visuals.priceChart} />}
          {visuals.attributionChart && (
            <AttributionChartCard data={visuals.attributionChart} />
          )}
        </div>
      )}

      {visuals.portfolioGuardrails && (
        <PortfolioGuardrailsCard data={visuals.portfolioGuardrails} />
      )}

      {visuals.causalChain && <CausalChainDrawer data={visuals.causalChain} />}
    </div>
  );
}
