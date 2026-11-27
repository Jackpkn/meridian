"use client";

import React, { useRef } from "react";
import { ArrowUp, Paperclip, Square } from "lucide-react";
import type { AdvisorRole } from "@/core/domain/conversation";

interface PromptComposerProps {
  investorName: string;
  value: string;
  role: AdvisorRole;
  isRunning: boolean;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onInterrupt: () => void;
  onUploadFile: (file: File) => void;
}

export function PromptComposer({
  investorName,
  value,
  role,
  isRunning,
  onChange,
  onSubmit,
  onInterrupt,
  onUploadFile,
}: PromptComposerProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const readOnly = role === "VIEWER";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!readOnly && !isRunning && value.trim()) onSubmit();
      }}
      className="rounded-2xl border border-rule bg-paper p-3 shadow-2xs transition-colors focus-within:border-accent/55"
    >
      <textarea
        rows={2}
        disabled={readOnly}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!readOnly && !isRunning && value.trim()) onSubmit();
          }
        }}
        placeholder={
          readOnly
            ? "Read-only Viewer mode — switch to Advisor or Admin in the sidebar to run analysis."
            : `Ask Meridian about ${investorName}'s portfolio, macro root causes, or a new allocation...`
        }
        className="w-full resize-none bg-transparent px-1 pb-2 text-sm text-ink placeholder:text-muted-ink focus:outline-none disabled:opacity-50"
      />

      <div className="flex items-center justify-between border-t border-rule/60 pt-2">
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.md,.txt,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={readOnly}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-linen/50 px-2.5 py-1 text-xs text-ink hover:bg-linen disabled:opacity-40"
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>Attach Statement / CSV</span>
          </button>
        </div>

        {isRunning ? (
          <button
            type="button"
            onClick={onInterrupt}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>Stop</span>
          </button>
        ) : (
          <button
            type="submit"
            disabled={readOnly || !value.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40 transition-opacity"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            <span>Analyze</span>
          </button>
        )}
      </div>
    </form>
  );
}
