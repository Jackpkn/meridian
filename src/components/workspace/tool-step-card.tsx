"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Wrench } from "lucide-react";
import type { ToolExecution } from "@/core/domain/conversation";

const LABELS: Record<string, string> = {
  investor_financial_picture: "Checked Investor Portfolio, P&L Impact & Suitability",
  investor_memory: "Accessed Investor Memory & skills.md",
  audit_evidence_sources: "Authenticated Sources & Deduplicated Lineage",
  fetch_market_price_window: "Verified Live Price Window & Volume Z-Score",
  fetch_macro_drivers: "Fetched Official FRED Macro & FX Drivers",
  run_quant_attribution: "Ran OLS Factor Attribution & Residual Check",
  run_quant_analysis: "Executed Sandboxed Quantitative Math Proof",
  discover_cross_asset_drivers: "Mapped Direct & Indirect Cross-Asset Drivers (Lead/Lag + FDR)",
  fetch_crypto_derivatives: "Checked Perpetual Funding, Open Interest & Liquidation Regime",
  fetch_sec_filings: "Inspected Official SEC EDGAR 8-K, 10-Q/10-K & Form 4 Filings",
  fetch_primary_evidence: "Audited Official Primary Releases & Wires (Noise Filtered)",
  query_knowledge_graph: "Traversed 3-Layer Financial Knowledge Graph",
  fetch_company_fundamentals: "Fetched Audited SEC EDGAR XBRL Fundamentals",
  score_investment_decision: "Computed Configurable Research Score & Constraint Gate",
  knowledge_loop: "Logged / Evaluated Decision Outcomes & Calibration",
  analyze_portfolio_lookthrough: "Computed ETF & Fund Look-Through Concentration & Coverage",
  run_portfolio_stress_test: "Ran Shrinkage Covariance, CVaR & Multi-Scenario Stress Tests",
  screen_investment_universe: "Screened Multi-Asset Investment Universe (Mandate-Filtered)",
  stage_portfolio_action: "Staged Portfolio Action for Explicit Human Approval",
};

const RUNNING_LABELS: Record<string, string> = {
  investor_financial_picture: "Checking Investor Portfolio, P&L Impact & Suitability…",
  investor_memory: "Reading Investor Memory & skills.md…",
  audit_evidence_sources: "Authenticating Sources & Deduplicating Lineage…",
  fetch_market_price_window: "Fetching Live Price Window & Volume Z-Score…",
  fetch_macro_drivers: "Fetching Official FRED Macro & FX Drivers…",
  run_quant_attribution: "Running OLS Factor Attribution & Residual Check…",
  run_quant_analysis: "Executing Sandboxed Quantitative Math Proof…",
  discover_cross_asset_drivers: "Mapping Direct & Indirect Cross-Asset Drivers…",
  fetch_crypto_derivatives: "Checking Perpetual Funding & Open Interest…",
  fetch_sec_filings: "Fetching Official SEC EDGAR Filings…",
  fetch_primary_evidence: "Auditing Official Primary Releases & Wires…",
  query_knowledge_graph: "Traversing 3-Layer Financial Knowledge Graph…",
  fetch_company_fundamentals: "Fetching Audited SEC EDGAR XBRL Fundamentals…",
  score_investment_decision: "Computing 5-Gate Score, Tax & Opportunity Cost…",
  knowledge_loop: "Updating / Evaluating Knowledge Loop…",
  analyze_portfolio_lookthrough: "Computing ETF & Fund Look-Through Concentration & Coverage…",
  run_portfolio_stress_test: "Running Portfolio Shrinkage Covariance & Stress Tests…",
  screen_investment_universe: "Screening Multi-Asset Investment Universe…",
  stage_portfolio_action: "Staging Portfolio Action for Explicit Approval…",
};

export function getToolLabel(toolName: string, isRunning: boolean): string {
  return isRunning
    ? RUNNING_LABELS[toolName] ?? `Running ${toolName}…`
    : LABELS[toolName] ?? toolName;
}

function formatToolInputPreview(raw: string): { meta: string; code?: string } {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && typeof parsed.code === "string") {
      const { code, ...rest } = parsed;
      return {
        meta: JSON.stringify(rest, null, 2),
        code,
      };
    }
  } catch {
    // Fall back to raw preview
  }
  return { meta: raw };
}

export function ToolStepCard({ execution }: { execution: ToolExecution }) {
  const [open, setOpen] = useState(false);
  const isRunning = execution.status === "running";
  const title = getToolLabel(execution.toolName, isRunning);
  const formattedInput = open ? formatToolInputPreview(execution.inputPreview) : null;

  return (
    <div className="my-1 pl-3 border-l-2 border-rule/70">
      <button
        type="button"
        onClick={() => !isRunning && setOpen((v) => !v)}
        disabled={isRunning}
        className="inline-flex items-center gap-1.5 text-xs text-muted-ink hover:text-ink transition-colors disabled:cursor-default"
      >
        {isRunning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : (
          <Wrench className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="font-medium text-left">{title}</span>
        {!isRunning && execution.durationMs !== undefined && (
          <span className="font-mono text-[11px] opacity-75">
            ({execution.durationMs}ms)
          </span>
        )}
        {!isRunning &&
          (open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          ))}
      </button>

      {open && !isRunning && formattedInput && (
        <div className="mt-1.5 rounded-xl border border-rule bg-linen/40 p-3 space-y-2 text-[11.5px]">
          <div className="font-mono text-[10.5px] uppercase text-muted-ink">
            Input
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-ink/90">
            {formattedInput.meta}
          </pre>
          {formattedInput.code && (
            <>
              <div className="font-mono text-[10.5px] uppercase text-muted-ink pt-1">
                Executed Math Script
              </div>
              <pre className="max-h-56 overflow-auto whitespace-pre font-mono text-[11px] rounded-lg border border-rule/80 bg-paper p-2.5 text-ink/90">
                {formattedInput.code}
              </pre>
            </>
          )}
          <div className="font-mono text-[10.5px] uppercase text-muted-ink pt-1">
            Verified Output
          </div>
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap font-mono text-ink/90">
            {execution.outputPreview}
          </pre>
        </div>
      )}
    </div>
  );
}
