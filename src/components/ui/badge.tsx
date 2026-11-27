"use client";

import React from "react";
import { cn } from "@/lib/cn";
import type { ThreadStatus } from "@/core/domain/conversation";

const STATUS_STYLES: Record<ThreadStatus, string> = {
  idle: "border-rule bg-linen text-muted-ink",
  running: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  waiting_approval:
    "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  completed:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  interrupted: "border-rule bg-linen text-muted-ink",
  failed: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
};

export function StatusBadge({
  status,
  className,
}: {
  status: ThreadStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
        STATUS_STYLES[status],
        className
      )}
    >
      {status.replace("_", " ")}
    </span>
  );
}

export function PillBadge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
  className?: string;
}) {
  const tones = {
    neutral: "border-rule bg-linen text-ink",
    success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    warning: "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300",
    danger: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
