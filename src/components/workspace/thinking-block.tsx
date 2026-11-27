"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Sparkles } from "lucide-react";
import { Markdown } from "@/components/ui/markdown";

interface ThinkingBlockProps {
  summary: string;
  detail?: string;
  steps?: string[];
  isLive?: boolean;
  defaultOpen?: boolean;
}

function cleanHeadline(raw: string): string {
  const m = raw.trim().match(/^\*\*([^*]+)\*\*/);
  if (m) return m[1].trim();
  return raw.replace(/\*\*/g, "").trim();
}

export function ThinkingBlock({
  summary,
  detail,
  steps = [],
  isLive = false,
  defaultOpen = false,
}: ThinkingBlockProps) {
  const [open, setOpen] = useState(defaultOpen || isLive);
  const headline = cleanHeadline(summary) || "Reasoning";
  const bodyBlocks =
    steps.length > 0 ? steps : detail && detail !== summary ? [detail] : [];
  const hasDetails = bodyBlocks.length > 0;

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => hasDetails && setOpen((v) => !v)}
        disabled={!hasDetails}
        className="inline-flex items-center gap-1.5 text-xs text-muted-ink hover:text-ink transition-colors disabled:cursor-default"
      >
        {isLive ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="font-medium text-left">{headline}</span>
        {hasDetails &&
          (open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          ))}
      </button>

      {open && hasDetails && (
        <div className="mt-1.5 rounded-xl border border-rule/80 bg-linen/30 px-3.5 py-2.5 space-y-2 text-xs text-muted-ink leading-relaxed">
          {bodyBlocks.map((block, idx) => (
            <div
              key={idx}
              className={idx > 0 ? "border-t border-rule/60 pt-2" : ""}
            >
              <Markdown content={block} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
