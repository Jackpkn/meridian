"use client";

import React, { useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, GitBranch } from "lucide-react";
import type { CausalChainVisual } from "@/core/domain/visuals";
import { cn } from "@/lib/cn";

interface CausalChainDrawerProps {
  data: CausalChainVisual;
}

export function CausalChainDrawer({ data }: CausalChainDrawerProps) {
  const [open, setOpen] = useState(false);

  const topPreview = data.drivers.slice(0, 2);
  if (data.drivers.length === 0 && data.multiHopPaths.length === 0) return null;

  // Clean 2-column layered SVG diagram dimensions
  const rows = Math.max(1, data.drivers.length);
  const rowH = 44;
  const svgH = Math.max(110, rows * rowH + 24);
  const svgW = 540;
  const leftX = 10;
  const leftW = 240;
  const rightX = 385;
  const rightW = 145;
  const targetY = svgH / 2;

  return (
    <div className="rounded-xl border border-rule/80 bg-linen/25 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-linen/50 rounded-xl transition-colors"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-ink">
            <GitBranch className="h-3.5 w-3.5 shrink-0" />
            <span>Causal Drivers</span>
          </span>
          {topPreview.map((d) => (
            <span
              key={d.symbol}
              className="inline-flex items-center gap-1 rounded-full border border-rule bg-paper px-2 py-0.5 font-mono text-[10px] text-ink"
            >
              <span>
                {d.symbol} ({d.windowReturnPct >= 0 ? "+" : ""}
                {d.windowReturnPct}%)
              </span>
              <ArrowRight className="h-2.5 w-2.5 text-muted-ink" />
              <span>{data.targetSymbol}</span>
              <span className="text-muted-ink">r={d.correlation}</span>
            </span>
          ))}
        </div>

        <span className="inline-flex items-center gap-1 text-[11px] text-muted-ink shrink-0">
          <span>Dependency Map</span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {open && (
        <div className="border-t border-rule/70 px-3.5 py-3 space-y-3 bg-paper rounded-b-xl">
          {data.drivers.length > 0 && (
            <div className="overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full min-w-[440px] h-auto"
                role="img"
                aria-label={`Cross-asset causal dependency map for ${data.targetSymbol}`}
              >
                {/* Connecting curved edges */}
                {data.drivers.map((d, idx) => {
                  const y = 12 + idx * rowH + rowH / 2;
                  const x1 = leftX + leftW;
                  const x2 = rightX;
                  const cx = (x1 + x2) / 2;
                  const stroke =
                    d.correlation >= 0 ? "#059669" : "#e11d48";
                  const opacity = d.statisticallySignificant ? 0.85 : 0.35;
                  const strokeW = d.statisticallySignificant ? 2 : 1.2;

                  return (
                    <g key={`edge_${d.symbol}`}>
                      <path
                        d={`M${x1},${y} C${cx},${y} ${cx},${targetY} ${x2},${targetY}`}
                        fill="none"
                        stroke={stroke}
                        strokeOpacity={opacity}
                        strokeWidth={strokeW}
                        strokeDasharray={d.relationType === "indirect" ? "4 3" : undefined}
                      />
                      <text
                        x={cx}
                        y={(y + targetY) / 2 - 3}
                        textAnchor="middle"
                        className="fill-muted-ink font-mono text-[9px]"
                      >
                        r={d.correlation}
                      </text>
                    </g>
                  );
                })}

                {/* Driver Nodes (Left Column) */}
                {data.drivers.map((d, idx) => {
                  const y = 12 + idx * rowH + 4;
                  const isNeg = d.windowReturnPct < 0;
                  return (
                    <g key={`node_${d.symbol}`}>
                      <rect
                        x={leftX}
                        y={y}
                        width={leftW}
                        height={rowH - 10}
                        rx={8}
                        className="fill-linen/50 stroke-rule"
                        strokeWidth={1}
                      />
                      <text
                        x={leftX + 10}
                        y={y + 14}
                        className="fill-ink font-mono text-[10px] font-semibold"
                      >
                        {d.symbol} · {d.relationType === "indirect" ? "Indirect" : "Direct"}
                      </text>
                      <text
                        x={leftX + 10}
                        y={y + 27}
                        className="fill-muted-ink text-[9px]"
                      >
                        {d.label.slice(0, 28)}
                      </text>
                      <text
                        x={leftX + leftW - 10}
                        y={y + 20}
                        textAnchor="end"
                        className={cn(
                          "font-mono text-[10px] font-medium",
                          isNeg
                            ? "fill-rose-600 dark:fill-rose-400"
                            : "fill-emerald-600 dark:fill-emerald-400"
                        )}
                      >
                        {d.windowReturnPct >= 0 ? "+" : ""}
                        {d.windowReturnPct}%
                      </text>
                    </g>
                  );
                })}

                {/* Target Asset Node (Right Column) */}
                <g>
                  <rect
                    x={rightX}
                    y={targetY - 26}
                    width={rightW}
                    height={52}
                    rx={10}
                    className="fill-accent"
                  />
                  <text
                    x={rightX + rightW / 2}
                    y={targetY - 4}
                    textAnchor="middle"
                    className="fill-accent-fg font-mono text-xs font-semibold"
                  >
                    {data.targetSymbol}
                  </text>
                  <text
                    x={rightX + rightW / 2}
                    y={targetY + 13}
                    textAnchor="middle"
                    className="fill-accent-fg/85 font-mono text-[10px]"
                  >
                    {data.targetWindowReturnPct >= 0 ? "+" : ""}
                    {data.targetWindowReturnPct.toFixed(2)}%
                  </text>
                </g>
              </svg>
            </div>
          )}

          {/* Multi-hop Knowledge Graph Paths */}
          {data.multiHopPaths.length > 0 && (
            <div className="space-y-1.5 border-t border-rule/70 pt-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-ink">
                Multi-Hop Economic Chains
              </div>
              {data.multiHopPaths.map((p, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-ink"
                >
                  {p.nodes.map((node, ni) => (
                    <React.Fragment key={`${node}_${ni}`}>
                      <span className="rounded border border-rule bg-linen/50 px-1.5 py-0.5">
                        {node}
                      </span>
                      {ni < p.nodes.length - 1 && (
                        <ArrowRight className="h-3 w-3 text-muted-ink" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9px] text-muted-ink border-t border-rule/70 pt-2">
            <span>Solid line = Direct link · Dashed = Indirect second-order</span>
            <span>Green = Positive corr · Red = Inverse corr</span>
          </div>
        </div>
      )}
    </div>
  );
}
